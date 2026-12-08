import { isRecord } from '../../common/http/upstream-json.js';

interface Installation {
  id: number;
  app_slug: string;
  suspended_at?: string | null;
  permissions: { pull_requests?: string; administration?: string };
}

interface Repository {
  id: number;
  full_name: string;
  private: boolean;
  archived: boolean;
  disabled: boolean;
  owner?: { type: string } | null;
}

export function isInstallation(value: unknown): value is Installation {
  if (!isRecord(value)) return false;
  const { id, app_slug, suspended_at, permissions } = value;
  return (
    typeof id === 'number' &&
    Number.isSafeInteger(id) &&
    id > 0 &&
    typeof app_slug === 'string' &&
    (suspended_at == null || typeof suspended_at === 'string') &&
    isRecord(permissions) &&
    (permissions.pull_requests === undefined ||
      typeof permissions.pull_requests === 'string') &&
    (permissions.administration === undefined ||
      typeof permissions.administration === 'string')
  );
}

export function isRepository(value: unknown): value is Repository {
  if (!isRecord(value)) return false;
  const {
    id,
    full_name,
    private: isPrivate,
    archived,
    disabled,
    owner,
  } = value;
  return (
    typeof id === 'number' &&
    Number.isSafeInteger(id) &&
    id > 0 &&
    typeof full_name === 'string' &&
    typeof isPrivate === 'boolean' &&
    typeof archived === 'boolean' &&
    typeof disabled === 'boolean' &&
    (owner == null || (isRecord(owner) && typeof owner.type === 'string'))
  );
}
