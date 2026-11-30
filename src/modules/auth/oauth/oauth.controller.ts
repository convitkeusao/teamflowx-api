import { CurrentUser } from '../../../common/decorators/current-user.decorator.js';
import { Public } from '../decorators/public.decorator.js';
import { RequireTrustedOrigin } from '../http/decorators/require-trusted-origin.decorator.js';
import {
  BadRequestException,
  Controller,
  Get,
  HttpException,
  Logger,
  Param,
  Post,
  Query,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import {
  API_PROXY_PREFIX,
  isProxiedApiResponse,
  isProxiedOAuthState,
  markOAuthState,
} from '../../../config/api-proxy.js';
import { CookieService } from '../http/cookie.service.js';
import { OAuthService } from './oauth.service.js';
import { OAuthLinkRequiredException } from './oauth-link-required.exception.js';
import type { OAuthProvider } from './oauth.types.js';
import { MfaPendingService } from '../mfa/mfa-pending.service.js';
import {
  JwtStrategy,
  type AuthenticatedUser,
} from '../strategies/jwt.strategy.js';

@Controller('auth/oauth')
export class OAuthController {
  private readonly logger = new Logger(OAuthController.name);

  constructor(
    private readonly oauthService: OAuthService,
    private readonly cookieService: CookieService,
    private readonly mfaPending: MfaPendingService,
    private readonly jwtStrategy: JwtStrategy,
  ) {}

  @Public()
  @Get(':provider')
  start(@Param('provider') providerInput: string, @Res() res: Response) {
    const provider = this.parseProvider(providerInput);
    const state = markOAuthState(res, this.cookieService.createOAuthState());
    this.cookieService.setOAuthState(res, provider, state);
    return res.redirect(this.oauthService.getAuthorizationUrl(provider, state));
  }

  @Post(':provider/link')
  @RequireTrustedOrigin()
  startLink(
    @Param('provider') providerInput: string,
    @CurrentUser() currentUser: AuthenticatedUser,
    @Res({ passthrough: true }) res: Response,
  ) {
    const provider = this.parseProvider(providerInput);
    const state = markOAuthState(res, this.cookieService.createOAuthState());
    const authorizationUrl = this.oauthService.getAuthorizationUrl(provider, state);
    this.cookieService.setOAuthState(res, provider, state, currentUser.sid);
    return { authorizationUrl };
  }

  @Public()
  @Get(':provider/callback')
  async callback(
    @Param('provider') providerInput: string,
    @Query('code') code: string | undefined,
    @Query('state') state: string | undefined,
    @Query('error') providerError: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const provider = this.parseProvider(providerInput);
    const frontend = this.cookieService.getFrontendBaseUrl();
    res.set('Cache-Control', 'no-store');
    res.set('Referrer-Policy', 'no-referrer');
    // The registered callback reaches Railway first. Complete it at the origin
    // that owns the state cookie, where the same state check still runs.
    if (isProxiedOAuthState(state) && !isProxiedApiResponse(res)) {
      const relay = new URL(`${API_PROXY_PREFIX}/auth/oauth/${provider}/callback`, frontend);
      relay.searchParams.set('state', state);
      if (typeof code === 'string') relay.searchParams.set('code', code);
      if (typeof providerError === 'string') relay.searchParams.set('error', providerError);
      return res.redirect(relay.toString());
    }
    const failureUrl = new URL('/auth/callback', frontend);
    failureUrl.searchParams.set('error', 'oauth');
    failureUrl.searchParams.set('provider', provider);

    if (providerError) {
      this.logger.warn(`OAuth callback (${provider}): provider returned an error.`);
      this.cookieService.consumeOAuthState(req, res, provider, undefined);
      return res.redirect(failureUrl.toString());
    }
    const oauthState = this.cookieService.consumeOAuthState(
      req,
      res,
      provider,
      state,
    );
    if (!oauthState || !code) {
      const reason = !oauthState ? 'missing or invalid state' : 'missing authorization code';
      this.logger.warn(`OAuth callback (${provider}): ${reason}.`);
      return res.redirect(failureUrl.toString());
    }

    try {
      if (oauthState.sessionId) {
        const token = this.cookieService.getAccessToken(req);
        if (!token) throw new UnauthorizedException();
        const user = await this.jwtStrategy.validateAccessToken(token);
        if (user.sid !== oauthState.sessionId)
          throw new UnauthorizedException();
        await this.oauthService.link(provider, code, user);
        const linkedUrl = new URL('/auth/callback', frontend);
        linkedUrl.searchParams.set('provider', provider);
        linkedUrl.searchParams.set('linked', 'true');
        return res.redirect(linkedUrl.toString());
      }

      const result = await this.oauthService.signIn(provider, code, req.get('user-agent'));
      if (result.status === 'totp_required') {
        this.mfaPending.setCookie(res, result.pendingToken);
        const mfaUrl = new URL('/auth/mfa', frontend);
        mfaUrl.searchParams.set('provider', provider);
        this.logger.log(`OAuth callback (${provider}): MFA required.`);
        return res.redirect(mfaUrl.toString());
      }
      this.cookieService.setSession(
        res,
        result.accessToken,
        result.refreshToken,
      );
      const successUrl = new URL('/auth/callback', frontend);
      successUrl.searchParams.set('provider', provider);
      this.logger.log(`OAuth callback (${provider}): session cookies set.`);
      return res.redirect(successUrl.toString());
    } catch (error) {
      if (error instanceof OAuthLinkRequiredException) {
        failureUrl.searchParams.set('error', 'oauth_link_required');
        this.logger.warn(`OAuth callback (${provider}): account linking required.`);
      } else if (error instanceof HttpException) {
        this.logger.warn(`OAuth callback (${provider}): request failed with HTTP ${error.getStatus()}.`);
      } else {
        this.logger.error(`OAuth callback (${provider}): unexpected sign-in error.`);
      }
      return res.redirect(failureUrl.toString());
    }
  }

  private parseProvider(value: string): OAuthProvider {
    if (value === 'github' || value === 'google') return value;
    throw new BadRequestException('OAuth provider không được hỗ trợ.');
  }
}
