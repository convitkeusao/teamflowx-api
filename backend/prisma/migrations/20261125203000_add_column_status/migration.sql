CREATE TYPE "ColumnStatus" AS ENUM ('backlog', 'todo', 'progress', 'review', 'done', 'warning', 'overdue');
ALTER TABLE "columns" ADD COLUMN "status" "ColumnStatus";
