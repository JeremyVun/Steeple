--liquibase formatted sql

-- The version of Steeple's statement of faith an applicant agreed to, when the role asks
-- (docs/backlog/job-board/design.md §17.11). Nullable with no default, so the image before it
-- runs against this table unchanged.

--changeset steeple:030-jobs-application-statement
ALTER TABLE job_applications ADD COLUMN "StatementVersion" character varying(50);
