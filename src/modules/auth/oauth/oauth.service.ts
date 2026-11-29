import { Injectable } from '@nestjs/common';
import { LoginFlowService } from '../mfa/login-flow.service.js';
import { OAuthProviderService } from './oauth-provider.service.js';
import { OAuthIdentityService } from './oauth-identity.service.js';
import type { OAuthLinkSession, OAuthProvider } from './oauth.types.js';

@Injectable()
export class OAuthService {
  constructor(
    private readonly providers: OAuthProviderService,
    private readonly identities: OAuthIdentityService,
    private readonly loginFlow: LoginFlowService,
  ) {}

  getAuthorizationUrl(provider: OAuthProvider, state: string) {
    return this.providers.getAuthorizationUrl(provider, state);
  }

  async signIn(provider: OAuthProvider, code: string, userAgent?: string) {
    const profile = await this.providers.getProfile(provider, code);
    return this.identities.withIdentity(profile, undefined, (userId, tx) =>
      this.loginFlow.complete(userId, tx, userAgent),
    );
  }

  async link(
    provider: OAuthProvider,
    code: string,
    session: OAuthLinkSession,
  ): Promise<void> {
    const profile = await this.providers.getProfile(provider, code);
    await this.identities.withIdentity(profile, session, () => undefined);
  }
}
