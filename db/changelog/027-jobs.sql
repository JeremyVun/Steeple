--liquibase formatted sql

-- Job board (docs/backlog/job-board/design.md §4): who is hiring, the towns roles are in, the
-- roles, and applications to them. Enum columns are integers (Steeple.Persistence/Constants/Job*).
-- Hand-maintained SQL is the source of truth; the Job* EF configurations mirror these tables
-- column-for-column.

--changeset steeple:027-jobs
CREATE TABLE job_organizations (
    "Id" uuid NOT NULL,
    "OwnerUserId" uuid NOT NULL,
    "Name" character varying(200) NOT NULL,
    "Kind" integer NOT NULL,
    "Tradition" character varying(80),
    "Website" character varying(300),
    "About" character varying(1500),
    -- The statement of belief this organization confirmed, and who ticked it. Null until then.
    "StatementVersion" character varying(50),
    "AffirmedAtUtc" timestamp with time zone,
    "AffirmedByUserId" uuid,
    "CreatedAtUtc" timestamp with time zone NOT NULL,
    "UpdatedAtUtc" timestamp with time zone NOT NULL,
    CONSTRAINT "PK_job_organizations" PRIMARY KEY ("Id"),
    CONSTRAINT "FK_job_organizations_users_OwnerUserId" FOREIGN KEY ("OwnerUserId")
        REFERENCES users ("Id") ON DELETE CASCADE,
    CONSTRAINT "FK_job_organizations_users_AffirmedByUserId" FOREIGN KEY ("AffirmedByUserId")
        REFERENCES users ("Id") ON DELETE SET NULL
);

-- An organization is one owner's use of one name: the same name typed in another case is the
-- same organization, and its statement is confirmed once.
CREATE UNIQUE INDEX "UX_job_organizations_OwnerUserId_Name"
    ON job_organizations ("OwnerUserId", lower("Name"));

CREATE TABLE job_places (
    "Id" uuid NOT NULL,
    "Town" character varying(120) NOT NULL,
    "State" character(2) NOT NULL,
    -- The town centre, so every role in one town shares one point.
    "Latitude" double precision NOT NULL,
    "Longitude" double precision NOT NULL,
    -- A named area, the region key, or null outside Virginia, DC and Maryland (JobAreas in the API).
    "AreaKey" character varying(60),
    "CreatedAtUtc" timestamp with time zone NOT NULL,
    CONSTRAINT "PK_job_places" PRIMARY KEY ("Id")
);

CREATE UNIQUE INDEX "UX_job_places_Town_State" ON job_places (lower("Town"), "State");

CREATE TABLE jobs (
    "Id" uuid NOT NULL,
    "OrganizationId" uuid NOT NULL,
    -- The public address of the role. Set once at publishing and never changed.
    "Slug" character varying(160) NOT NULL,
    "Title" character varying(160) NOT NULL,
    "RoleType" integer NOT NULL,
    "Employment" integer NOT NULL,
    "HoursNote" character varying(300),
    "PlaceId" uuid,
    "IsRemote" boolean NOT NULL DEFAULT false,
    "PayMin" numeric(12,2),
    "PayMax" numeric(12,2),
    "PayPeriod" integer,
    "PayText" character varying(200),
    -- Housing and StatementOfFaith are three-valued: null means the employer did not say.
    "Housing" boolean,
    "BenefitsText" character varying(1000),
    "StatementOfFaith" boolean,
    "ClosingDate" date,
    -- True = open until filled, which is different from a closing date nobody stated.
    "NoClosingDate" boolean NOT NULL DEFAULT false,
    "Summary" character varying(6000) NOT NULL,
    -- One item per line.
    "Responsibilities" character varying(4000),
    "Qualifications" character varying(4000),
    "Attendance" character varying(200),
    "SourceUrl" character varying(500),
    -- Answers to posting questions that have no column, keyed by question id.
    "Extra" jsonb NOT NULL DEFAULT '{}',
    -- 1 open, 2 closed. Expiry and takedown are judged on read; no worker flips this.
    "Status" integer NOT NULL,
    "PublishedAtUtc" timestamp with time zone NOT NULL,
    "ExpiresAtUtc" timestamp with time zone NOT NULL,
    "ClosedAtUtc" timestamp with time zone,
    "TakenDownAtUtc" timestamp with time zone,
    "TakenDownBy" character varying(100),
    "CreatedAtUtc" timestamp with time zone NOT NULL,
    "UpdatedAtUtc" timestamp with time zone NOT NULL,
    CONSTRAINT "PK_jobs" PRIMARY KEY ("Id"),
    CONSTRAINT "FK_jobs_job_organizations_OrganizationId" FOREIGN KEY ("OrganizationId")
        REFERENCES job_organizations ("Id") ON DELETE CASCADE,
    CONSTRAINT "FK_jobs_job_places_PlaceId" FOREIGN KEY ("PlaceId")
        REFERENCES job_places ("Id") ON DELETE RESTRICT,
    CONSTRAINT "CK_jobs_place_unless_remote" CHECK ("PlaceId" IS NOT NULL OR "IsRemote")
);

CREATE UNIQUE INDEX "UX_jobs_Slug" ON jobs ("Slug");
CREATE INDEX "IX_jobs_Open_PublishedAtUtc" ON jobs ("PublishedAtUtc" DESC) WHERE "Status" = 1;
CREATE INDEX "IX_jobs_OrganizationId" ON jobs ("OrganizationId");
CREATE INDEX "IX_jobs_Retention" ON jobs ("ExpiresAtUtc", "Id");

CREATE TABLE job_applications (
    "Id" uuid NOT NULL,
    "JobId" uuid NOT NULL,
    "ApplicantUserId" uuid NOT NULL,
    "ApplicantName" character varying(200) NOT NULL,
    -- The reply address the applicant gave on the form.
    "ApplicantEmail" character varying(254) NOT NULL,
    "Note" character varying(4000) NOT NULL,
    -- The résumé's key in the private document store; never a public address.
    "ResumeKey" character varying(300) NOT NULL,
    "ResumeFileName" character varying(200) NOT NULL,
    "ResumeContentType" character varying(100) NOT NULL,
    "ResumeSizeBytes" integer NOT NULL,
    "Extra" jsonb NOT NULL DEFAULT '{}',
    "CreatedAtUtc" timestamp with time zone NOT NULL,
    CONSTRAINT "PK_job_applications" PRIMARY KEY ("Id"),
    -- RESTRICT on both: deleting a row from under its résumé would orphan the stored file, so
    -- the service deletes the file and the row together before a role or account can go.
    CONSTRAINT "FK_job_applications_jobs_JobId" FOREIGN KEY ("JobId")
        REFERENCES jobs ("Id") ON DELETE RESTRICT,
    CONSTRAINT "FK_job_applications_users_ApplicantUserId" FOREIGN KEY ("ApplicantUserId")
        REFERENCES users ("Id") ON DELETE RESTRICT
);

CREATE UNIQUE INDEX "UX_job_applications_JobId_ApplicantUserId"
    ON job_applications ("JobId", "ApplicantUserId");
CREATE INDEX "IX_job_applications_ApplicantUserId_CreatedAtUtc"
    ON job_applications ("ApplicantUserId", "CreatedAtUtc");

--rollback DROP TABLE job_applications;
--rollback DROP TABLE jobs;
--rollback DROP TABLE job_places;
--rollback DROP TABLE job_organizations;
