import { Injectable } from '@nestjs/common';
import { LocksStorage, type LockStore } from '@nestjs/locks';
import { PrismaService } from '../../prisma/prisma.service.js';

@Injectable()
export class MailLockStore implements LockStore {
  constructor(
    private readonly prisma: PrismaService,
    storage: LocksStorage,
  ) {
    storage.registerSource(this);
  }

  async acquire(key: string, owner: string, ttl: number) {
    const [row] = await this.prisma.$queryRaw<{ fencing_token: number }[]>`
      INSERT INTO mail_schedule_locks (key, owner, fencing_token, expires_at)
      VALUES (${key}, ${owner}, 1, clock_timestamp() + ${ttl} * interval '1 millisecond')
      ON CONFLICT (key) DO UPDATE SET
        owner = EXCLUDED.owner,
        fencing_token = mail_schedule_locks.fencing_token + 1,
        expires_at = clock_timestamp() + ${ttl} * interval '1 millisecond'
      WHERE mail_schedule_locks.expires_at <= clock_timestamp()
      RETURNING fencing_token
    `;
    return row
      ? { acquired: true as const, fencingToken: row.fencing_token }
      : { acquired: false as const };
  }

  async renew(key: string, owner: string, ttl: number) {
    const count = await this.prisma.$executeRaw`
      UPDATE mail_schedule_locks SET expires_at = clock_timestamp() + ${ttl} * interval '1 millisecond'
      WHERE key = ${key} AND owner = ${owner} AND expires_at > clock_timestamp()
    `;
    return count === 1;
  }

  async release(key: string, owner: string) {
    const count = await this.prisma.$executeRaw`
      UPDATE mail_schedule_locks SET expires_at = clock_timestamp()
      WHERE key = ${key} AND owner = ${owner} AND expires_at > clock_timestamp()
    `;
    return count === 1;
  }
}
