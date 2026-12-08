import { BadGatewayException, BadRequestException, ForbiddenException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomBytes } from 'node:crypto';
import { SecretCipher } from '../../common/crypto/secret-cipher.service.js';
import { isRecord, readUpstreamJson } from '../../common/http/upstream-json.js';
import { isAccessToken } from '../auth/oauth/oauth-response.js';
import type { GitHubRepositoryPermission } from './dto/invite-project-member.dto.js';
import { isInstallation, isRepository } from './project-github-response.js';

type Setup = { userId: string; expiresAt: number; kind: 'state' | 'ticket'; value: string };
const lifetime = 15 * 60_000;

@Injectable()
export class ProjectGitHubService {
  constructor(private readonly config: ConfigService, private readonly cipher: SecretCipher) {}

  private settings() {
    const clientId = this.config.get<string>('PROJECT_GITHUB_APP_CLIENT_ID');
    const secret = this.config.get<string>('PROJECT_GITHUB_APP_CLIENT_SECRET');
    const slug = this.config.get<string>('PROJECT_GITHUB_APP_SLUG');
    const callback = this.config.get<string>('PROJECT_GITHUB_APP_CALLBACK_URL');
    if (!clientId || !secret || !slug || !/^[a-z0-9-]+$/.test(slug) || !callback) {
      throw new ServiceUnavailableException('Chưa cấu hình GitHub App để tạo dự án.');
    }
    return { clientId, secret, slug, callback, installUrl: `https://github.com/apps/${slug}/installations/new` };
  }

  private seal(userId: string, kind: Setup['kind'], value: string) {
    return Buffer.from(this.cipher.encrypt(JSON.stringify({
      userId, kind, value, expiresAt: Date.now() + lifetime,
    } satisfies Setup))).toString('base64url');
  }

  private unseal(userId: string, kind: Setup['kind'], token: string) {
    try {
      const setup = JSON.parse(this.cipher.decrypt(Buffer.from(token, 'base64url').toString('utf8'))) as Setup;
      if (setup.kind === kind && setup.userId === userId && setup.expiresAt > Date.now() && setup.value) {
        return setup.value;
      }
    } catch {
      // Invalid or tampered state is treated like an expired setup.
    }
    throw new BadRequestException('Kết nối GitHub đã hết hạn hoặc không hợp lệ. Hãy kết nối lại.');
  }

  start(userId: string) {
    const { clientId, callback } = this.settings();
    const verifier = randomBytes(32).toString('base64url');
    const state = this.seal(userId, 'state', verifier);
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: callback,
      state,
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      code_challenge_method: 'S256',
    });
    return { state, authorizationUrl: `https://github.com/login/oauth/authorize?${params}` };
  }

  async exchange(userId: string, state: string, code: string) {
    const verifier = this.unseal(userId, 'state', state);
    const { clientId, secret, callback } = this.settings();
    const response = await this.fetchJson('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: { Accept: 'application/json' },
      body: new URLSearchParams({
        client_id: clientId, client_secret: secret, redirect_uri: callback, code, code_verifier: verifier,
      }),
    }, isAccessToken);
    if (!response.access_token) throw new BadRequestException('GitHub chưa cấp quyền. Hãy kết nối lại.');
    return { ticket: this.seal(userId, 'ticket', response.access_token) };
  }

  async repositories(userId: string, ticket: string) {
    const accessToken = this.unseal(userId, 'ticket', ticket);
    const { installUrl } = this.settings();
    const installations = await this.installations(accessToken);
    const repositories = [];
    for (const installation of installations) {
      const repos = await this.installationRepositories(accessToken, installation.id);
      repositories.push(...repos.filter((repo) => !repo.archived && !repo.disabled).map((repo) => ({
        installationId: String(installation.id),
        id: String(repo.id),
        name: repo.full_name,
        private: repo.private,
      })));
    }
    return { installUrl, repositories };
  }

  async verifyRepository(userId: string, ticket: string, installationId: string, repoId: string) {
    const accessToken = this.unseal(userId, 'ticket', ticket);
    const installation = (await this.installations(accessToken)).find(({ id }) => String(id) === installationId);
    if (installation) {
      const repo = (await this.installationRepositories(accessToken, installation.id))
        .find(({ id, disabled, archived }) => String(id) === repoId && !disabled && !archived);
      if (repo) return {
        githubInstallationId: installationId,
        githubRepositoryId: repoId,
        githubRepositoryName: repo.full_name,
      };
    }
    throw new ForbiddenException('Bạn và GitHub App cần quyền truy cập kho mã đã chọn.');
  }

  async inviteCollaborator(userId: string, ticket: string, installationId: string, repoId: string, username: string, permission: GitHubRepositoryPermission) {
    const token = this.unseal(userId, 'ticket', ticket);
    const installation = (await this.installations(token)).find(({ id }) => String(id) === installationId);
    if (installation?.permissions.administration !== 'write') {
      throw new ForbiddenException('Bạn cần quyền truy cập repo và GitHub App cần quyền Administration: Write đã được phê duyệt.');
    }
    const repo = (await this.installationRepositories(token, installation.id))
      .find(({ id, disabled, archived }) => String(id) === repoId && !disabled && !archived);
    if (!repo) throw new ForbiddenException('Bạn và GitHub App cần quyền truy cập kho mã đã chọn.');
    const organization = repo.owner?.type === 'Organization';
    if (!organization && permission === 'pull') {
      throw new BadRequestException('Quyền chỉ đọc khả dụng cho repo thuộc tổ chức. Repo cá nhân cấp quyền cộng tác.');
    }

    const path = repo.full_name.split('/').map(encodeURIComponent).join('/');
    const url = `https://api.github.com/repos/${path}/collaborators/${encodeURIComponent(username)}`;
    const headers = {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
    };
    const existing = await this.request(url, { headers });
    if (existing.status === 204) return 'access_granted' as const;
    if (existing.status !== 404) {
      throw new ForbiddenException('Không kiểm tra được quyền thành viên trên GitHub. Hãy kiểm tra quyền của bạn trên repo.');
    }
    const result = await this.request(url, {
      method: 'PUT',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify(organization ? { permission } : {}),
    });
    if (result.status === 201) return 'sent' as const;
    if (result.status === 204) return 'access_granted' as const;
    if (result.status === 422 || result.status === 404) {
      throw new BadRequestException('GitHub từ chối lời mời. Hãy kiểm tra username và cài đặt của repo.');
    }
    if (result.status === 401 || result.status === 403) {
      throw new ForbiddenException('GitHub chưa cho phép tài khoản của bạn gửi lời mời vào repo này.');
    }
    throw new BadGatewayException('GitHub tạm thời không gửi được lời mời. Hãy thử lại.');
  }

  private async installations(token: string) {
    const { slug } = this.settings();
    return (await this.list('user/installations', 'installations', token, isInstallation))
      .filter((app) => app.app_slug === slug && !app.suspended_at &&
        ['read', 'write'].includes(app.permissions?.pull_requests ?? ''));
  }

  private installationRepositories(token: string, id: number) {
    return this.list(`user/installations/${id}/repositories`, 'repositories', token, isRepository);
  }

  private async list<Key extends string, Item>(
    path: string,
    key: Key,
    token: string,
    isItem: (value: unknown) => value is Item,
  ): Promise<Item[]> {
    const isPage = (value: unknown): value is Record<Key, Item[]> => {
      const items = isRecord(value) ? value[key] : undefined;
      return Array.isArray(items) && items.every(isItem);
    };
    const results: Item[] = [];
    for (let page = 1; ; page += 1) {
      const data = await this.fetchJson(`https://api.github.com/${path}?per_page=100&page=${page}`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
      }, isPage);
      const items = data[key];
      results.push(...items);
      if (items.length < 100) return results;
    }
  }

  private async request(url: string, options: RequestInit) {
    try {
      return await fetch(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(8000) });
    } catch (cause) {
      throw new BadGatewayException('Không kết nối được GitHub. Hãy thử lại.', { cause });
    }
  }

  private async fetchJson<T>(
    url: string,
    options: RequestInit,
    isPayload: (value: unknown) => value is T,
  ): Promise<T> {
    const response = await this.request(url, options);
    if (response.status === 401) throw new ForbiddenException('Quyền GitHub đã hết hạn. Hãy kết nối lại.');
    if (response.status === 403 || response.status === 404) {
      throw new ForbiddenException('GitHub chưa cấp quyền truy cập. Hãy kiểm tra cài đặt của kho mã.');
    }
    if (!response.ok) throw new BadGatewayException('GitHub tạm thời không phản hồi yêu cầu.');
    return readUpstreamJson(response, isPayload, 'GitHub trả dữ liệu không hợp lệ.');
  }
}
