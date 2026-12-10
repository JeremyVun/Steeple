--liquibase formatted sql

-- Hours a week on a role, and the state of an application: the employer's mark, when they
-- first opened it and when its sender last changed it (docs/backlog/job-board/design.md §17.15).
-- Each column is nullable or defaulted, so the image before it runs against these tables unchanged.

--changeset steeple:031-jobs-hours-and-application-state
ALTER TABLE jobs ADD COLUMN "HoursPerWeek" smallint;
ALTER TABLE jobs ADD CONSTRAINT "CK_jobs_HoursPerWeek" CHECK ("HoursPerWeek" IS NULL OR "HoursPerWeek" BETWEEN 1 AND 80);
ALTER TABLE job_applications ADD COLUMN "Status" integer NOT NULL DEFAULT 0;
ALTER TABLE job_applications ADD CONSTRAINT "CK_job_applications_Status" CHECK ("Status" IN (0, 1, 2));
ALTER TABLE job_applications ADD COLUMN "OpenedAtUtc" timestamp with time zone;
ALTER TABLE job_applications ADD COLUMN "UpdatedAtUtc" timestamp with time zone;
