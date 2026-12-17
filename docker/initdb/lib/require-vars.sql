-- Shared by the role scripts. For each secret, a value passed with `psql -v name=...` wins, then the
-- environment variable named below, so the same script serves the bootstrap script (psql -v) and the
-- Docker entrypoint (which cannot pass -v but passes environment variables).
-- Secrets are never stored in the repository.
\if :{?app_password}
\else
  \getenv app_password IMS_APP_PASSWORD
\endif
\if :{?retention_password}
\else
  \getenv retention_password IMS_RETENTION_PASSWORD
\endif
\if :{?app_password}
\else
  \echo 'ERROR: app_password is not set (psql -v app_password=... or IMS_APP_PASSWORD)'
  -- \quit would only end this included file, so abort the whole run with an error instead
  \set ON_ERROR_STOP on
  DO $$ BEGIN RAISE EXCEPTION 'app_password is not set'; END $$;
\endif
\if :{?retention_password}
\else
  \echo 'ERROR: retention_password is not set (psql -v retention_password=... or IMS_RETENTION_PASSWORD)'
  \set ON_ERROR_STOP on
  DO $$ BEGIN RAISE EXCEPTION 'retention_password is not set'; END $$;
\endif
