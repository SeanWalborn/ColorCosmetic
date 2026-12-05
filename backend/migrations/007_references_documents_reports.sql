CREATE TABLE product_references (
  company_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  item_id uuid NOT NULL,
  target_item_id uuid,
  source_text text NOT NULL CHECK (btrim(source_text) <> ''),
  relationship text NOT NULL CHECK (relationship IN ('reference','reuse_colors','packaging','supersedes')),
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id,id),
  FOREIGN KEY (company_id,item_id) REFERENCES product_items,
  FOREIGN KEY (company_id,target_item_id) REFERENCES product_items,
  CHECK (target_item_id IS NULL OR target_item_id <> item_id)
);
CREATE UNIQUE INDEX product_reference_unique ON product_references
  (company_id,item_id,relationship,lower(btrim(source_text)));
CREATE INDEX product_reference_target_idx ON product_references (company_id,target_item_id);
CREATE TABLE manufacturing_documents (
  company_id uuid NOT NULL REFERENCES companies,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  item_id uuid,
  component_id uuid,
  factory_id uuid,
  run_id uuid,
  filename text NOT NULL CHECK (btrim(filename) <> ''),
  description text NOT NULL CHECK (btrim(description) <> ''),
  notes text NOT NULL DEFAULT '',
  object_key text UNIQUE,
  mime_type text,
  byte_size integer CHECK (byte_size BETWEEN 1 AND 20971520),
  uploaded_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id,id),
  FOREIGN KEY (company_id,item_id) REFERENCES product_items,
  FOREIGN KEY (company_id,component_id,item_id) REFERENCES item_components (company_id,id,item_id),
  FOREIGN KEY (company_id,factory_id) REFERENCES factories,
  FOREIGN KEY (company_id,run_id) REFERENCES production_runs,
  FOREIGN KEY (company_id,uploaded_by) REFERENCES company_memberships,
  CHECK (component_id IS NULL OR item_id IS NOT NULL),
  CHECK (item_id IS NOT NULL OR factory_id IS NOT NULL OR run_id IS NOT NULL),
  CHECK ((object_key IS NULL AND mime_type IS NULL AND byte_size IS NULL)
    OR (object_key IS NOT NULL AND mime_type IS NOT NULL AND byte_size IS NOT NULL))
);
CREATE INDEX manufacturing_documents_item_idx ON manufacturing_documents (company_id,item_id);
CREATE INDEX manufacturing_documents_run_idx ON manufacturing_documents (company_id,run_id);
ALTER TABLE reports ALTER COLUMN project_id DROP NOT NULL;
ALTER TABLE reports ADD COLUMN format_version integer NOT NULL DEFAULT 1;
CREATE INDEX reports_history_idx ON reports (company_id, created_at DESC);

DO $$
DECLARE relation text;
BEGIN
  FOREACH relation IN ARRAY ARRAY['product_references','manufacturing_documents'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', relation);
    EXECUTE format(
      'CREATE POLICY company_isolation ON %I USING (company_id = nullif(current_setting(''app.company_id'', true), '''')::uuid) WITH CHECK (company_id = nullif(current_setting(''app.company_id'', true), '''')::uuid)',
      relation
    );
    EXECUTE format('CREATE TRIGGER set_updated_at BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION set_updated_at()', relation);
    EXECUTE format('CREATE TRIGGER record_workspace_history AFTER INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION record_workspace_history()', relation);
  END LOOP;
END;
$$;
