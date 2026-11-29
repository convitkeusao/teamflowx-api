import { AsyncLocalStorage } from 'node:async_hooks';
import type { PrismaService } from '../../prisma/prisma.service.js';
import type { ActivityAction, Prisma } from '../../generated/prisma/client.js';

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

export function withActivityTransaction<T>(
  prisma: PrismaService,
  work: (
    tx: Prisma.TransactionClient,
    record: (event: ActivityEvent) => void,
  ) => Promise<T>,
) {
  const write = activityWriter.getStore();
  return prisma.$transaction(async (tx) => {
    const events: ActivityEvent[] = [];
    const result = await work(tx, (event) => {
      if (write) events.push(event);
    });
    if (write && events.length) await write(tx, events);
    return result;
  });
}
