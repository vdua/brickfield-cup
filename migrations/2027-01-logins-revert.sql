-- Undo migrations/2027-01-logins.sql. Run only after the code is back to the version before #95 (that code signs in
-- with the shared KID_PIN / PARENT_PIN secrets, so put them back in the Pages settings first if they were deleted).
--   npx wrangler d1 execute brickfield-db --remote --file=migrations/2027-01-logins-revert.sql
-- Emails, password and PIN hashes and kid devices are dropped. Login events keep kid 1 (the old code shows them for
-- kid 1 either way).

DROP TABLE IF EXISTS login_failures;
DROP TABLE IF EXISTS devices;
DROP INDEX IF EXISTS idx_parents_email;
ALTER TABLE kids DROP COLUMN pin_hash;
ALTER TABLE parents DROP COLUMN password_hash;
ALTER TABLE parents DROP COLUMN email;
