import type { Prisma } from '../../generated/prisma/client.js';

export async function enqueueWelcomeEmail(
  tx: Prisma.TransactionClient,
  userId: string,
) {
  await tx.mailOutbox.create({
    data: { id: `welcome-${userId}`, kind: 'welcome', reference: userId },
  });
}
