ALTER TABLE product_items ADD COLUMN quantity integer CHECK (quantity >= 0),
  ADD COLUMN vessel_details text NOT NULL DEFAULT '',
  ADD COLUMN reference_notes text NOT NULL DEFAULT '';
ALTER TABLE library_colors ADD COLUMN category text NOT NULL DEFAULT '';
ALTER TABLE production_runs ADD COLUMN status text NOT NULL DEFAULT 'planned'
  CHECK (status IN ('planned','scheduled','in_production','completed','cancelled')),
  ADD COLUMN library_color_id uuid,
  ADD COLUMN formula_id uuid,
  ADD COLUMN sample_revision_id uuid,
  ADD FOREIGN KEY (company_id, library_color_id) REFERENCES library_colors,
  ADD FOREIGN KEY (company_id, formula_id) REFERENCES formulas,
  ADD FOREIGN KEY (company_id, sample_revision_id) REFERENCES sample_revisions;
ALTER TABLE image_metadata ADD COLUMN production_run_id uuid,
  ADD COLUMN factory_sample_id uuid,
  ADD FOREIGN KEY (company_id, production_run_id) REFERENCES production_runs,
  ADD FOREIGN KEY (company_id, factory_sample_id) REFERENCES factory_samples;

CREATE TABLE workspace_history (
  company_id uuid NOT NULL REFERENCES companies,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  resource text NOT NULL,
  record_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN ('INSERT', 'UPDATE', 'DELETE')),
  actor_id uuid,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  previous jsonb,
  current jsonb,
  PRIMARY KEY (company_id, id),
  FOREIGN KEY (company_id, actor_id) REFERENCES company_memberships
);
CREATE INDEX workspace_history_record_idx ON workspace_history (company_id, resource, record_id, recorded_at DESC);
CREATE INDEX workspace_history_activity_idx ON workspace_history (company_id, recorded_at DESC);
ALTER TABLE workspace_history ENABLE ROW LEVEL SECURITY;
CREATE POLICY company_isolation ON workspace_history
  USING (company_id = nullif(current_setting('app.company_id', true), '')::uuid)
  WITH CHECK (company_id = nullif(current_setting('app.company_id', true), '')::uuid);

CREATE FUNCTION record_workspace_history() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  prior jsonb;
  latest jsonb;
  actor uuid := nullif(current_setting('app.actor_id', true), '')::uuid;
BEGIN
  IF TG_OP <> 'INSERT' THEN prior := to_jsonb(OLD) - 'object_key' - 'updated_at'; END IF;
  IF TG_OP <> 'DELETE' THEN latest := to_jsonb(NEW) - 'object_key' - 'updated_at'; END IF;
  IF prior IS DISTINCT FROM latest THEN
    INSERT INTO workspace_history (company_id,resource,record_id,action,actor_id,previous,current)
    VALUES ((coalesce(latest, prior)->>'company_id')::uuid, TG_TABLE_NAME,
      (coalesce(latest, prior)->>'id')::uuid, TG_OP, actor, prior, latest);
  END IF;
  RETURN NULL;
END;
$$;

DO $$
DECLARE relation text;
BEGIN
  FOREACH relation IN ARRAY ARRAY[
    'projects','product_items','item_components','library_colors','item_color_selections',
    'suppliers','factories','formulas','factory_samples','sample_revisions','image_metadata','production_runs'
  ] LOOP
    EXECUTE format('CREATE TRIGGER record_workspace_history AFTER INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION record_workspace_history()', relation);
  END LOOP;
END;
$$;
