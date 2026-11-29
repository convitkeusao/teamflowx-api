import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HttpException } from '@nestjs/common';
import { UsersService } from './users.service.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { AuthenticatedUser } from '../auth/strategies/jwt.strategy.js';

const user: AuthenticatedUser = {
  id: 'c492431d-8a3c-4c26-b826-67eacfed43e8',
  sid: '082d4c8f-f905-40fd-8c41-94e20d747a03',
  email: 'member@example.test',
  fullName: 'Member',
  avatarUrl: null,
};
const code = '123456';

function setup({
  hasMembership = false,
  totpEnabled = false,
  totpValid = true,
} = {}) {
  const operations: string[] = [];
  const tx = {
    membership: {
      findFirst: async () => (hasMembership ? { id: 'membership' } : null),
    },
    authSession: {
      findFirst: async ({ where }: { where: Prisma.AuthSessionWhereInput }) => {
        assert.equal(where.id, user.sid);
        assert.equal(where.userId, user.id);
        assert.equal(where.revokedAt, null);
        return {
          user: {
            email: user.email,
            security: { totpEnabledAt: totpEnabled ? new Date() : null },
          },
        };
      },
    },
    emailOtp: {
      deleteMany: async () => {
        operations.push('delete-otps');
      },
    },
    user: {
      delete: async () => {
        operations.push('delete-user');
      },
    },
  } as unknown as Prisma.TransactionClient;

  const dependencies = [
    tx,
    {
      requestDeletionOtp: async (
        email: string,
        ip: string,
        sessionId: string,
      ) => {
        assert.equal(email, user.email);
        assert.equal(ip, '192.0.2.1');
        assert.equal(sessionId, user.sid);
        operations.push('issue-otp');
        return true;
      },
    },
    {
      verifyDeletionOtp: async (
        email: string,
        suppliedCode: string,
        sessionId: string,
        confirm: (db: Prisma.TransactionClient) => Promise<boolean>,
      ) => {
        assert.equal(email, user.email);
        assert.equal(suppliedCode, code);
        assert.equal(sessionId, user.sid);
        return confirm(tx);
      },
    },
    {
      verifySecondFactor: async (
        _userId: string,
        _code: string,
        db: Prisma.TransactionClient,
      ) => {
        assert.equal(db, tx);
        operations.push('verify-totp');
        return totpValid;
      },
    },
    {
      withLock: async (
        _userId: string,
        run: (db: Prisma.TransactionClient) => Promise<unknown>,
        db: Prisma.TransactionClient,
      ) => {
        assert.equal(db, tx);
        return run(db);
      },
      verify: async (
        _userId: string,
        run: (db: Prisma.TransactionClient) => Promise<unknown>,
        db: Prisma.TransactionClient,
      ) => {
        assert.equal(db, tx);
        return run(db);
      },
    },
  ] as unknown as ConstructorParameters<typeof UsersService>;
  return { service: new UsersService(...dependencies), operations };
}

const hasStatus = (status: number) => (error: unknown) =>
  error instanceof HttpException && error.getStatus() === status;

void test('remaining memberships block both requesting a code and deleting', async () => {
  const { service, operations } = setup({ hasMembership: true });
  await assert.rejects(
    () => service.requestDeletionOtp(user, '192.0.2.1'),
    hasStatus(409),
  );
  await assert.rejects(
    () => service.deleteAccount(user, { code }),
    hasStatus(409),
  );
  assert.deepEqual(operations, []);
});

void test('requesting a code returns its expiry and MFA requirement', async () => {
  const { service, operations } = setup({ totpEnabled: true });
  assert.deepEqual(await service.requestDeletionOtp(user, '192.0.2.1'), {
    expiresIn: 300,
    totpRequired: true,
  });
  assert.deepEqual(operations, ['issue-otp']);
});

void test('deletion enforces TOTP for accounts with MFA enabled', async () => {
  const { service, operations } = setup({
    totpEnabled: true,
    totpValid: false,
  });
  await assert.rejects(
    () => service.deleteAccount(user, { code }),
    hasStatus(403),
  );
  await assert.rejects(
    () => service.deleteAccount(user, { code, totpCode: '654321' }),
    hasStatus(401),
  );
  assert.deepEqual(operations, ['verify-totp']);
});

void test('confirmed deletion removes personal records without deleting group data', async () => {
  const { service, operations } = setup({ totpEnabled: true });
  await service.deleteAccount(user, { code, totpCode: '654321' });
  assert.deepEqual(operations, ['verify-totp', 'delete-otps', 'delete-user']);
});
