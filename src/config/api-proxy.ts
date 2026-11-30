import type { RequestHandler, Response } from 'express';

export const API_PROXY_PREFIX = '/api';
const PROXIED_OAUTH_STATE_PREFIX = 'proxy_';

export const rewriteApiProxyPath: RequestHandler = (request, response, next) => {
  if (request.url.startsWith(`${API_PROXY_PREFIX}/`)) {
    request.url = request.url.slice(API_PROXY_PREFIX.length);
    response.setHeader('Cache-Control', 'no-store');
  }
  next();
};

export function isProxiedApiResponse(response: Response): boolean {
  return response.req?.originalUrl?.startsWith(`${API_PROXY_PREFIX}/`) ?? false;
}

export function apiCookiePath(response: Response, path: string): string {
  if (!isProxiedApiResponse(response)) return path;
  return path === '/' ? API_PROXY_PREFIX : `${API_PROXY_PREFIX}${path}`;
}

export function markOAuthState(response: Response, state: string): string {
  return isProxiedApiResponse(response) ? `${PROXIED_OAUTH_STATE_PREFIX}${state}` : state;
}

export function isProxiedOAuthState(state: unknown): state is string {
  return typeof state === 'string' && /^proxy_[\w-]{43}$/.test(state);
}
