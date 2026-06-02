
UPDATE app_users u
SET role_id = r.id
FROM roles r
WHERE r.nama = u.role
  AND u.role_id IS NULL;
;
