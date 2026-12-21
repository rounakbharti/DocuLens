-- pg-boss keeps its tables here and creates them itself when the API starts. Jobs only hold ids.
CREATE SCHEMA IF NOT EXISTS pgboss;
--> statement-breakpoint
GRANT USAGE, CREATE ON SCHEMA pgboss TO doculens_app;
