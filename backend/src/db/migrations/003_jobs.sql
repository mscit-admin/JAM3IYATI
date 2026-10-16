-- De-duplication of scheduled job side effects (e.g. one reminder per obligation per day).
CREATE TABLE job_runs (
  key         TEXT PRIMARY KEY,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
