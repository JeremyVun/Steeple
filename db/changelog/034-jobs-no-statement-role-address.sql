--liquibase formatted sql

-- Steeple has no statement of faith (docs/backlog/job-board/design.md §17.21), so the columns that
-- recorded one go, with whatever the dev seed put in them. The image before this reads them:
-- apply it with the image that does not. A role may now carry a street address and a point of its
-- own; all four columns null means the role is placed by its town alone.

--changeset steeple:034-jobs-no-statement
ALTER TABLE job_organizations
    DROP COLUMN "StatementVersion",
    DROP COLUMN "AffirmedAtUtc",
    DROP COLUMN "AffirmedByUserId";
ALTER TABLE jobs DROP COLUMN "StatementOfFaith";
ALTER TABLE job_applications DROP COLUMN "StatementVersion";
--rollback ALTER TABLE job_applications ADD COLUMN "StatementVersion" character varying(50);
--rollback ALTER TABLE jobs ADD COLUMN "StatementOfFaith" boolean;
--rollback ALTER TABLE job_organizations ADD COLUMN "StatementVersion" character varying(50), ADD COLUMN "AffirmedAtUtc" timestamp with time zone, ADD COLUMN "AffirmedByUserId" uuid CONSTRAINT "FK_job_organizations_users_AffirmedByUserId" REFERENCES users ("Id") ON DELETE SET NULL;

--changeset steeple:034-jobs-role-address
ALTER TABLE jobs
    ADD COLUMN "AddressLine" character varying(200),
    ADD COLUMN "Postcode" character varying(10),
    ADD COLUMN "Latitude" double precision,
    ADD COLUMN "Longitude" double precision,
    ADD CONSTRAINT "CK_jobs_address_with_point" CHECK (
        ("AddressLine" IS NULL AND "Postcode" IS NULL AND "Latitude" IS NULL AND "Longitude" IS NULL)
        OR ("AddressLine" IS NOT NULL AND "Latitude" IS NOT NULL AND "Longitude" IS NOT NULL));
--rollback ALTER TABLE jobs DROP CONSTRAINT "CK_jobs_address_with_point", DROP COLUMN "AddressLine", DROP COLUMN "Postcode", DROP COLUMN "Latitude", DROP COLUMN "Longitude";
