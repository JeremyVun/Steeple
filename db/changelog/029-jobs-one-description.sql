--liquibase formatted sql

-- One description box (docs/backlog/job-board/design.md §16.9): responsibilities, qualifications
-- and benefits fold into Summary, then their columns and Attendance go. Production held no roles
-- when this was written; the fold keeps development data readable.

--changeset steeple:029-jobs-one-description
ALTER TABLE jobs ALTER COLUMN "Summary" TYPE character varying(10000);

UPDATE jobs SET "Summary" = left(
    "Summary"
    || CASE WHEN nullif(btrim("Responsibilities"), '') IS NULL THEN ''
       ELSE E'\n\nResponsibilities\n- ' || replace(btrim("Responsibilities"), E'\n', E'\n- ') END
    || CASE WHEN nullif(btrim("Qualifications"), '') IS NULL THEN ''
       ELSE E'\n\nQualifications\n- ' || replace(btrim("Qualifications"), E'\n', E'\n- ') END
    || CASE WHEN nullif(btrim("BenefitsText"), '') IS NULL THEN ''
       ELSE E'\n\nBenefits\n' || btrim("BenefitsText") END,
    10000)
WHERE nullif(btrim("Responsibilities"), '') IS NOT NULL
   OR nullif(btrim("Qualifications"), '') IS NOT NULL
   OR nullif(btrim("BenefitsText"), '') IS NOT NULL;

ALTER TABLE jobs
    DROP COLUMN "Responsibilities",
    DROP COLUMN "Qualifications",
    DROP COLUMN "BenefitsText",
    DROP COLUMN "Attendance";
