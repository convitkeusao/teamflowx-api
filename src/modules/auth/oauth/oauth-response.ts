import { isRecord } from '../../../common/http/upstream-json.js';

interface AccessToken {
  access_token?: string;
}

interface GoogleUserInfo {
  sub?: string;
  email?: string;
  email_verified?: boolean;
  name?: string | null;
  picture?: string | null;
}

interface GitHubUserInfo {
  id?: number;
  login?: string;
  name?: string | null;
  avatar_url?: string | null;
}

interface GitHubEmail {
  email: string;
  primary: boolean;
  verified: boolean;
}

export function isAccessToken(value: unknown): value is AccessToken {
  return (
    isRecord(value) &&
    (value.access_token === undefined || typeof value.access_token === 'string')
  );
}

export function isGoogleUserInfo(value: unknown): value is GoogleUserInfo {
  if (!isRecord(value)) return false;
  const { sub, email, email_verified, name, picture } = value;
  return (
    (sub === undefined || typeof sub === 'string') &&
    (email === undefined || typeof email === 'string') &&
    (email_verified === undefined || typeof email_verified === 'boolean') &&
    (name == null || typeof name === 'string') &&
    (picture == null || typeof picture === 'string')
  );
}

export function isGitHubUserInfo(value: unknown): value is GitHubUserInfo {
  if (!isRecord(value)) return false;
  const { id, login, name, avatar_url } = value;
  return (
    (id === undefined ||
      (typeof id === 'number' && Number.isSafeInteger(id) && id > 0)) &&
    (login === undefined || typeof login === 'string') &&
    (name == null || typeof name === 'string') &&
    (avatar_url == null || typeof avatar_url === 'string')
  );
}

export function isGitHubEmailList(value: unknown): value is GitHubEmail[] {
  return (
    Array.isArray(value) &&
    value.every(
      (item: unknown) =>
        isRecord(item) &&
        typeof item.email === 'string' &&
        typeof item.primary === 'boolean' &&
        typeof item.verified === 'boolean',
    )
  );
}
