import { BadGatewayException, BadRequestException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { isRecord, readUpstreamJson } from '../../common/http/upstream-json.js';

interface PullRequest {
  title: string;
  state: 'open' | 'closed';
  merged?: boolean;
  draft?: boolean;
  updated_at?: string | null;
}

function isPullRequest(value: unknown): value is PullRequest {
  if (!isRecord(value)) return false;
  const { title, state, merged, draft, updated_at } = value;
  return (
    typeof title === 'string' &&
    (state === 'open' || state === 'closed') &&
    (merged === undefined || typeof merged === 'boolean') &&
    (draft === undefined || typeof draft === 'boolean') &&
    (updated_at == null || typeof updated_at === 'string')
  );
}

export function parseGitHubPullRequest(value: string) {
  const match = /^https:\/\/github\.com\/([a-z\d-]{1,39})\/([a-z\d_.-]{1,100})\/pull\/([1-9]\d{0,11})\/?$/i.exec(value.trim());
  if (!match || match[2] === '.' || match[2] === '..') {
    throw new BadRequestException('Dùng URL pull request dạng https://github.com/owner/repo/pull/42.');
  }
  const [, owner, repository, number] = match;
  return { owner, repository, number: Number(number), url: `https://github.com/${owner}/${repository}/pull/${number}` };
}

export async function readGitHubPullRequest(url: string) {
  const { owner, repository, number } = parseGitHubPullRequest(url);
  let response: Response;
  try {
    response = await fetch(`https://api.github.com/repos/${owner}/${repository}/pulls/${number}`, {
      headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'TeamflowX' },
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    });
  } catch (cause) {
    throw new BadGatewayException('Không kết nối được GitHub. Hãy thử lại.', { cause });
  }
  if (response.status === 404) {
    throw new NotFoundException('GitHub không tìm thấy PR công khai. Hãy kiểm tra liên kết hoặc mở PR trên GitHub.');
  }
  if (response.status === 403 || response.status === 429) {
    throw new ServiceUnavailableException('GitHub đang giới hạn truy vấn. Hãy thử lại sau.');
  }
  if (!response.ok) throw new BadGatewayException('Không lấy được trạng thái PR từ GitHub.');

  const pull = await readUpstreamJson(response, isPullRequest, 'GitHub trả về dữ liệu PR không hợp lệ.');
  return {
    number,
    title: pull.title,
    status: pull.merged ? 'merged' : pull.state === 'closed' ? 'closed' : pull.draft ? 'draft' : 'open',
    updatedAt: pull.updated_at ?? null,
  };
}
