import {
  BadGatewayException,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { readUpstreamJson } from '../../../common/http/upstream-json.js';
import { normalizeEmail } from '../email-otp/email-otp-code.js';
import { isAccessToken, isGitHubEmailList, isGitHubUserInfo, isGoogleUserInfo } from './oauth-response.js';
import type { OAuthProfile, OAuthProvider } from './oauth.types.js';

@Injectable()
export class OAuthProviderService {
  private readonly logger = new Logger(OAuthProviderService.name);

  constructor(private readonly configService: ConfigService) { }

  getAuthorizationUrl(provider: OAuthProvider, state: string): string {
    const { clientId, redirectUri } = this.getProviderConfig(provider);
    const url = new URL(provider === 'google'
      ? 'https://accounts.google.com/o/oauth2/v2/auth'
      : 'https://github.com/login/oauth/authorize');
    url.searchParams.set('client_id', clientId);
    url.searchParams.set('redirect_uri', redirectUri);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('state', state);
    url.searchParams.set('scope', provider === 'google' ? 'openid email profile' : 'read:user user:email');
    return url.toString();
  }

  private getProviderConfig(provider: OAuthProvider) {
    const name = provider === 'google' ? 'Google' : 'GitHub';
    const prefix = provider.toUpperCase();
    const clientId = this.configService.get<string>(`${prefix}_CLIENT_ID`);
    const clientSecret = this.configService.get<string>(`${prefix}_CLIENT_SECRET`);
    const apiBaseUrl =
      this.configService.get<string>('API_BASE_URL') ??
      this.configService.get<string>('API_URL') ??
      'http://localhost:3000';
    const configuredRedirectUri = this.configService.get<string>(`${prefix}_REDIRECT_URI`)?.trim();
    const redirectUri = configuredRedirectUri || (provider === 'google'
      ? `${apiBaseUrl.replace(/\/$/, '')}/auth/oauth/google/callback`
      : undefined);

    if (!clientId || !clientSecret || !redirectUri) {
      throw new ServiceUnavailableException(`${name} sign-in is not configured.`);
    }
    return { clientId, clientSecret, redirectUri };
  }

  async getProfile(provider: OAuthProvider, code: string): Promise<OAuthProfile> {
    if (provider === 'google') return this.getGoogleProfile(code);

    const config = this.getProviderConfig('github');
    const tokenResponse = await this.fetchJson(
      'https://github.com/login/oauth/access_token',
      {
        method: 'POST',
        headers: {
          accept: 'application/json',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          code,
          client_id: config.clientId,
          client_secret: config.clientSecret,
          redirect_uri: config.redirectUri,
        }),
      },
      isAccessToken,
    );
    if (!tokenResponse.access_token) {
      this.logger.warn('GitHub token exchange did not return an access token.');
      throw new UnauthorizedException();
    }

    const headers = {
      authorization: `Bearer ${tokenResponse.access_token}`,
      accept: 'application/vnd.github+json',
      'x-github-api-version': '2022-11-28',
      'user-agent': 'TeamflowX',
    };
    const [user, emails] = await Promise.all([
      this.fetchJson('https://api.github.com/user', { headers }, isGitHubUserInfo),
      this.fetchJson('https://api.github.com/user/emails', { headers }, isGitHubEmailList),
    ]);
    const email = emails.find((item) => item.primary && item.verified)?.email;
    if (!user.id || !email) {
      this.logger.warn(!user.id
        ? 'GitHub profile did not include an account ID.'
        : 'GitHub account did not return a verified primary email.');
      throw new UnauthorizedException(
        'GitHub account needs a verified primary email.',
      );
    }
    return {
      provider: 'github',
      providerAccountId: String(user.id),
      email: normalizeEmail(email),
      fullName: user.name?.trim() || user.login || email.split('@')[0],
      avatarUrl: user.avatar_url ?? null,
      username: user.login ?? null,
    };
  }

  private async getGoogleProfile(code: string): Promise<OAuthProfile> {
    const { clientId, clientSecret, redirectUri } = this.getProviderConfig('google');
    const token = await this.fetchJson(
      'https://oauth2.googleapis.com/token',
      {
        method: 'POST',
        body: new URLSearchParams({
          code,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: redirectUri,
          grant_type: 'authorization_code',
        }),
      },
      isAccessToken,
    );
    if (!token.access_token) throw new UnauthorizedException();

    const user = await this.fetchJson(
      'https://openidconnect.googleapis.com/v1/userinfo',
      { headers: { authorization: `Bearer ${token.access_token}` } },
      isGoogleUserInfo,
    );
    const email = normalizeEmail(user.email ?? '');
    if (!user.sub || !email || user.email_verified !== true) {
      throw new UnauthorizedException('Google account needs a verified email.');
    }
    return {
      provider: 'google',
      providerAccountId: user.sub,
      email,
      fullName: user.name?.trim() || email.split('@')[0],
      avatarUrl: user.picture ?? null,
      username: null,
    };
  }

  private async fetchJson<T>(
    url: string,
    init: RequestInit,
    isPayload: (value: unknown) => value is T,
  ): Promise<T> {
    const timeout = AbortSignal.timeout(8_000);
    const response = await fetch(url, {
      ...init,
      signal: init.signal ? AbortSignal.any([init.signal, timeout]) : timeout,
    }).catch((cause: unknown) => {
      throw new BadGatewayException('Could not connect to the OAuth provider.', { cause });
    });
    if (!response.ok) {
      this.logger.warn(`OAuth provider response from ${new URL(url).hostname}: HTTP ${response.status}.`);
      if (response.status === 429 || response.status >= 500) {
        throw new BadGatewayException('OAuth provider is temporarily unavailable.');
      }
      throw new UnauthorizedException('OAuth provider rejected the request.');
    }
    return readUpstreamJson(response, isPayload, 'OAuth provider returned invalid data.');
  }
}
