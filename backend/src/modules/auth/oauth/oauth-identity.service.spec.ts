import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PrismaService } from '../../../prisma/prisma.service.js';
import { OAuthIdentityService } from './oauth-identity.service.js';
import { OAuthLinkRequiredException } from './oauth-link-required.exception.js';
import type { OAuthProfile } from './oauth.types.js';

const profile: OAuthProfile = {
  provider: 'github',
  providerAccountId: 'provider-account',
  email: 'user@gmail.com',
  fullName: 'Test User',
  avatarUrl: null,
  username: null,
};

function fixture(existingUser: { id: string } | null, googleIdentity?: { id: string; userId: string }) {
  const linkedUsers: string[] = [];
  const tx = {
    $queryRaw: async () => [{ id: 'session' }],
    user: {
      findUnique: async () => existingUser,
      create: async () => ({ id: 'new-user' }),
    },
    authIdentity: {
      findUnique: async ({ where }: { where: { provider_providerAccountId?: { provider: string; providerAccountId: string } } }) =>
        where.provider_providerAccountId?.provider === 'GOOGLE' &&
        where.provider_providerAccountId.providerAccountId === profile.providerAccountId
          ? googleIdentity ?? null
          : null,
      update: async () => undefined,
      create: async ({ data }: { data: { userId: string } }) => {
        linkedUsers.push(data.userId);
      },
    },
    mailOutbox: { create: async () => undefined },
  };
  const prisma = {
    $transaction: async <T>(run: (transaction: typeof tx) => Promise<T>) => run(tx),
  } as unknown as PrismaService;
  return { service: new OAuthIdentityService(prisma), linkedUsers };
}

test('an authenticated email user can explicitly link GitHub to the same account', async () => {
  const { service, linkedUsers } = fixture({ id: 'existing-user' });
  const userId = await service.withIdentity(
    profile,
    { id: 'existing-user', sid: 'session', expiresAt: Date.now() + 60_000 },
    (id) => id,
  );
  assert.equal(userId, 'existing-user');
  assert.deepEqual(linkedUsers, ['existing-user']);
});

test('GitHub can create an account without first signing in by email', async () => {
  const { service, linkedUsers } = fixture(null);
  const userId = await service.withIdentity(profile, undefined, (id) => id);
  assert.equal(userId, 'new-user');
  assert.deepEqual(linkedUsers, ['new-user']);
});

test('GitHub cannot attach to an existing user by email alone', async () => {
  const { service, linkedUsers } = fixture({ id: 'existing-user' });
  await assert.rejects(
    service.withIdentity(profile, undefined, (id) => id),
    OAuthLinkRequiredException,
  );
  assert.deepEqual(linkedUsers, []);
});

test('Google sign-in reuses an existing identity by its Google account ID', async () => {
  const { service, linkedUsers } = fixture({ id: 'different-email-user' }, {
    id: 'google-identity',
    userId: 'original-user',
  });
  const userId = await service.withIdentity({ ...profile, provider: 'google' }, undefined, (id) => id);
  assert.equal(userId, 'original-user');
  assert.deepEqual(linkedUsers, []);
});
