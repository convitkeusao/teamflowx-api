INSERT INTO "boards" ("id", "group_id", "name", "created_by", "updated_at")
SELECT gen_random_uuid(), project.id, 'Kanban', owner.user_id, CURRENT_TIMESTAMP
FROM "groups" project
LEFT JOIN "memberships" owner
  ON owner.group_id = project.id AND owner.role = 'OWNER'
WHERE NOT EXISTS (
  SELECT 1 FROM "boards" WHERE "boards".group_id = project.id
);
