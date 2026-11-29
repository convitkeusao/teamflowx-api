import { Injectable } from '@nestjs/common';
import { Locks } from '@nestjs/locks';
import { Cron } from '@nestjs/schedule';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';

const zone = 'Asia/Ho_Chi_Minh';
const localDay = new Intl.DateTimeFormat('sv-SE', { timeZone: zone });

export async function digestActivityCount(
  tx: Prisma.TransactionClient,
  userId: string,
  day: string,
) {
  const [result] = await tx.$queryRaw<{ count: number }[]>`
    SELECT count(*)::integer AS count
    FROM board_activities a
    JOIN boards b ON b.id = a.board_id
    JOIN memberships m ON m.group_id = b.group_id
    WHERE m.user_id = ${userId}::uuid AND m.joined_at <= a.created_at
      AND a.created_at >= (((${day}::date - 1) + time '18:00') AT TIME ZONE ${zone})
      AND a.created_at < ((${day}::date + time '18:00') AT TIME ZONE ${zone})
      AND (a.task_id IS NOT NULL OR a.action = 'TASK_DELETED')
  `;
  return result?.count ?? 0;
}

@Injectable()
export class MailDigestService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly locks: Locks,
  ) {}

  // Retry scheduling every five minutes during the evening if the worker was down at 18:00.
  @Cron('*/5 18-23 * * *', { timeZone: zone, waitForCompletion: true })
  async scheduleDigest() {
    const day = localDay.format(new Date());
    const lock = await this.locks.acquire('mail-digest-' + day);
    if (!lock) return;
    try {
      await this.prisma.$transaction(
        async (tx) => {
          const run = await tx.mailDigestRun.createMany({
            data: { day },
            skipDuplicates: true,
          });
          if (run.count === 0) return;
          await tx.$executeRaw`
          INSERT INTO mail_outbox (id, kind, reference, context)
          SELECT DISTINCT concat('digest-', ${day}::text, '-', m.user_id), 'digest', m.user_id, ${day}
          FROM board_activities a
          JOIN boards b ON b.id = a.board_id
          JOIN memberships m ON m.group_id = b.group_id AND m.joined_at <= a.created_at
          WHERE a.created_at >= (((${day}::date - 1) + time '18:00') AT TIME ZONE ${zone})
            AND a.created_at < ((${day}::date + time '18:00') AT TIME ZONE ${zone})
            AND (a.task_id IS NOT NULL OR a.action = 'TASK_DELETED')
          ON CONFLICT (id) DO NOTHING
        `;
        },
        { timeout: 30_000 },
      );
    } finally {
      await lock.release();
    }
  }
}
