import type { Prisma } from '../../generated/prisma/client.js';

export interface TaskPositionChange {
  id: string;
  fromColumnId: string;
  columnId: string;
  position: number;
}

export async function lockTaskOrder(
  tx: Prisma.TransactionClient,
  columnIds: readonly string[],
): Promise<void> {
  // All task-order writers acquire overlapping locks in the same order.
  await tx.$executeRaw`
    SELECT pg_advisory_xact_lock(lock_key)
    FROM (
      SELECT DISTINCT hashtextextended('kanban-task-order:' || lower(id), 0) AS lock_key
      FROM jsonb_array_elements_text(${JSON.stringify(columnIds)}::jsonb) AS cols(id)
      ORDER BY lock_key
    ) AS ordered_locks
  `;
}

export function writeTaskPositions(
  tx: Prisma.TransactionClient,
  changes: TaskPositionChange[],
): Promise<number> {
  return tx.$executeRaw`
    UPDATE tasks AS task
    SET column_id = changes."columnId",
        position = changes.position,
        updated_at = statement_timestamp()
    FROM jsonb_to_recordset(${JSON.stringify(changes)}::jsonb) AS changes(
      id uuid, "fromColumnId" uuid, "columnId" uuid, position integer
    )
    WHERE task.id = changes.id
      AND task.column_id = changes."fromColumnId"
      AND task.archived_at IS NULL
  `;
}
