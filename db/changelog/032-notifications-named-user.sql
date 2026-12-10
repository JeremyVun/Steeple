--liquibase formatted sql

-- The account a notification names other than its recipient (an applicant who withdrew), so
-- deleting that account deletes the row and its deliveries (docs/contracts/persistence.md).
-- Never sent to a client. Nullable, so the image before it writes these rows unchanged.

--changeset steeple:032-notifications-named-user
ALTER TABLE notifications ADD COLUMN "NamedUserId" uuid;
CREATE INDEX "IX_notifications_NamedUserId" ON notifications ("NamedUserId") WHERE "NamedUserId" IS NOT NULL;
--rollback DROP INDEX "IX_notifications_NamedUserId";
--rollback ALTER TABLE notifications DROP COLUMN "NamedUserId";
