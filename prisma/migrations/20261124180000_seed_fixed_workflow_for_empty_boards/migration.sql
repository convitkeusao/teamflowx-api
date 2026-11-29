INSERT INTO "columns" ("id", "board_id", "name", "position", "updated_at")
SELECT gen_random_uuid(), board.id, stage.name, stage.position, CURRENT_TIMESTAMP
FROM "boards" board
CROSS JOIN (VALUES
  ('Backlog', 0),
  ('Sẵn sàng', 1),
  ('Đang làm', 2),
  ('Chờ review', 3),
  ('Hoàn thành', 4)
) AS stage(name, position)
WHERE NOT EXISTS (
  SELECT 1 FROM "columns" WHERE "columns".board_id = board.id
);
