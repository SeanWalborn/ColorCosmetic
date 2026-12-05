-- Use a separate non-owner, NOSUPERUSER, NOBYPASSRLS runtime role.
-- Never grant customer table access to the current health-only API role.
DO $$
DECLARE relation text;
BEGIN
  FOREACH relation IN ARRAY ARRAY[
    'projects','product_items','suppliers','factories','formulas','library_colors',
    'item_color_selections','factory_samples','sample_revisions','image_metadata',
    'reports','production_runs'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', relation);
    EXECUTE format(
      'CREATE POLICY company_isolation ON %I USING (company_id = nullif(current_setting(''app.company_id'', true), '''')::uuid) WITH CHECK (company_id = nullif(current_setting(''app.company_id'', true), '''')::uuid)',
      relation
    );
  END LOOP;
END;
$$;
