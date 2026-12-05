CREATE TABLE import_jobs (
  company_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL,
  uploaded_by uuid NOT NULL,
  source_name text NOT NULL,
  source_sha256 text NOT NULL,
  source_key text NOT NULL UNIQUE,
  state text NOT NULL DEFAULT 'uploaded' CHECK (state IN ('uploaded','processing','review','failed','committed')),
  message text,
  committed_at timestamptz,
  committed_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, id),
  FOREIGN KEY (company_id, project_id) REFERENCES projects,
  FOREIGN KEY (company_id, uploaded_by) REFERENCES company_memberships,
  FOREIGN KEY (company_id, committed_by) REFERENCES company_memberships
);
CREATE TRIGGER set_updated_at BEFORE UPDATE ON import_jobs FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TABLE import_slides (
  company_id uuid NOT NULL,
  job_id uuid NOT NULL,
  slide_number integer NOT NULL CHECK (slide_number > 0),
  evidence jsonb NOT NULL,
  PRIMARY KEY (company_id, job_id, slide_number),
  FOREIGN KEY (company_id, job_id) REFERENCES import_jobs ON DELETE CASCADE
);
CREATE TABLE import_media (
  company_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  job_id uuid NOT NULL,
  slide_number integer NOT NULL,
  object_key text NOT NULL UNIQUE,
  mime_type text NOT NULL,
  byte_size integer NOT NULL CHECK (byte_size BETWEEN 1 AND 10485760),
  evidence jsonb NOT NULL,
  PRIMARY KEY (company_id, id),
  FOREIGN KEY (company_id, job_id, slide_number) REFERENCES import_slides ON DELETE CASCADE
);
CREATE INDEX import_media_slide_idx ON import_media (company_id, job_id, slide_number);
CREATE TABLE import_candidates (
  company_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  job_id uuid NOT NULL,
  item_number text NOT NULL,
  source_slides integer[] NOT NULL,
  draft jsonb NOT NULL,
  decision text NOT NULL DEFAULT 'review' CHECK (decision IN ('review','create','update','skip')),
  item_id uuid,
  PRIMARY KEY (company_id, id),
  UNIQUE (company_id, job_id, item_number),
  FOREIGN KEY (company_id, job_id) REFERENCES import_jobs ON DELETE CASCADE,
  FOREIGN KEY (company_id, item_id) REFERENCES product_items
);
DO $$
DECLARE relation text;
BEGIN
  FOREACH relation IN ARRAY ARRAY['import_jobs','import_slides','import_media','import_candidates'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', relation);
    EXECUTE format(
      'CREATE POLICY company_isolation ON %I USING (company_id = nullif(current_setting(''app.company_id'', true), '''')::uuid) WITH CHECK (company_id = nullif(current_setting(''app.company_id'', true), '''')::uuid)',
      relation
    );
  END LOOP;
END;
$$;
