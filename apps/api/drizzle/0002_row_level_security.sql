-- Foreign keys that clear only the reference and leave user_id in place.

ALTER TABLE documents
  ADD CONSTRAINT documents_active_version_fk
  FOREIGN KEY (active_version_id, id, user_id)
  REFERENCES document_versions (id, document_id, user_id)
  ON DELETE SET NULL (active_version_id);
--> statement-breakpoint
ALTER TABLE citations
  ADD CONSTRAINT citations_chunk_fk
  FOREIGN KEY (chunk_id, user_id) REFERENCES chunks (id, user_id)
  ON DELETE SET NULL (chunk_id),
  ADD CONSTRAINT citations_document_fk
  FOREIGN KEY (document_id, user_id) REFERENCES documents (id, user_id)
  ON DELETE SET NULL (document_id),
  ADD CONSTRAINT citations_version_fk
  FOREIGN KEY (version_id, user_id) REFERENCES document_versions (id, user_id)
  ON DELETE SET NULL (version_id);
--> statement-breakpoint

-- The role the API connects as. Roles are shared by the whole server, so it may exist already.
-- The migration runner sets its password from DATABASE_URL.

DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'doculens_app') THEN
    CREATE ROLE doculens_app NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
  END IF;
END
$$;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO doculens_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO doculens_app;
--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO doculens_app;
--> statement-breakpoint

-- Every row belongs to one user, and only that user's transactions can see it. Once a
-- transaction ends the setting reads as '' rather than null, hence the nullif.

CREATE FUNCTION current_user_id() RETURNS uuid
  LANGUAGE sql STABLE
  RETURN nullif(current_setting('app.user_id', true), '')::uuid;
--> statement-breakpoint
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE users FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY owner_only ON users
  USING (id = current_user_id()) WITH CHECK (id = current_user_id());
--> statement-breakpoint
DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'sessions', 'documents', 'document_versions', 'file_blobs', 'chunks',
    'conversations', 'messages', 'citations'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', tbl);
    EXECUTE format(
      'CREATE POLICY owner_only ON %I
         USING (user_id = current_user_id()) WITH CHECK (user_id = current_user_id())',
      tbl
    );
  END LOOP;
END
$$;
--> statement-breakpoint

-- Logging in and reading a session cookie happen before the user is known. These two functions
-- run as the owner and are the only way around the policies above.

CREATE FUNCTION auth_find_user_by_email(p_email text)
  RETURNS TABLE (id uuid, password_hash text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  AS $$ SELECT u.id, u.password_hash FROM public.users u WHERE u.email = lower(p_email) $$;
--> statement-breakpoint
CREATE FUNCTION auth_get_session(p_session_id text)
  RETURNS TABLE (user_id uuid, expires_at timestamptz)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  AS $$
    SELECT s.user_id, s.expires_at FROM public.sessions s
    WHERE s.id = p_session_id AND s.expires_at > now()
  $$;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION auth_find_user_by_email(text), auth_get_session(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION auth_find_user_by_email(text), auth_get_session(text) TO doculens_app;
