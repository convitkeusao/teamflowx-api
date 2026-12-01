import { AsyncLocalStorage } from 'node:async_hooks';
import type { PrismaService } from '../../prisma/prisma.service.js';
import type { ActivityAction, Prisma } from '../../generated/prisma/client.js';
import { measurePerformance, startPerformanceSpan } from '../../common/http/request-performance.js';

type ActivityEvent = {
  boardId: string;
  taskId?: string;
  action: ActivityAction;
  metadata?: Prisma.InputJsonValue;
};

type ActivityWriter = (
  tx: Prisma.TransactionClient,
  events: ActivityEvent[],
) => Promise<void>;
export const activityWriter = new AsyncLocalStorage<ActivityWriter>();

export async function withActivityTransaction<T>(
  prisma: PrismaService,
  work: (
    tx: Prisma.TransactionClient,
    record: (event: ActivityEvent) => void,
  ) => Promise<T>,
) {
  const write = activityWriter.getStore();
  const endTransaction = startPerformanceSpan('transaction');
  const endBegin = startPerformanceSpan('transaction_begin');
  let endFinalize: (() => void) | undefined;
  try {
    return await prisma.$transaction(async (tx) => {
      endBegin();
      const events: ActivityEvent[] = [];
      try {
        const result = await work(tx, (event) => {
          if (write) events.push(event);
        });
        if (write && events.length) {
          await measurePerformance('activity_write', () => write(tx, events));
        }
        return result;
      } finally {
        endFinalize = startPerformanceSpan('transaction_finalize');
      }
    });
  } finally {
    if (endFinalize) endFinalize();
    else endBegin();
    endTransaction();
  }
}
