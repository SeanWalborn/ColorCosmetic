ALTER TABLE product_items
  ADD COLUMN packaging text NOT NULL DEFAULT '',
  ADD COLUMN production_notes text NOT NULL DEFAULT '';

CREATE TABLE item_components (
  company_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  item_id uuid NOT NULL,
  name text NOT NULL CHECK (btrim(name) <> ''),
  description text NOT NULL DEFAULT '',
  packaging text NOT NULL DEFAULT '',
  production_notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, id),
  UNIQUE (company_id, id, item_id),
  FOREIGN KEY (company_id, item_id) REFERENCES product_items ON DELETE CASCADE
);
CREATE INDEX components_item_idx ON item_components (company_id, item_id);
CREATE TRIGGER set_updated_at BEFORE UPDATE ON item_components FOR EACH ROW EXECUTE FUNCTION set_updated_at();
ALTER TABLE item_components ENABLE ROW LEVEL SECURITY;
CREATE POLICY company_isolation ON item_components
  USING (company_id = nullif(current_setting('app.company_id', true), '')::uuid)
  WITH CHECK (company_id = nullif(current_setting('app.company_id', true), '')::uuid);

ALTER TABLE item_color_selections ADD COLUMN component_id uuid,
  ADD FOREIGN KEY (company_id, component_id, item_id) REFERENCES item_components (company_id, id, item_id);
CREATE INDEX selections_component_idx ON item_color_selections (company_id, component_id);

-- A manually entered reference can await a future authenticated file upload.
ALTER TABLE image_metadata
  ALTER COLUMN object_key DROP NOT NULL,
  ALTER COLUMN mime_type DROP NOT NULL,
  ALTER COLUMN byte_size DROP NOT NULL,
  ADD COLUMN item_id uuid,
  ADD COLUMN component_id uuid,
  ADD CONSTRAINT image_storage_fields CHECK (
    (object_key IS NULL AND mime_type IS NULL AND byte_size IS NULL)
    OR (object_key IS NOT NULL AND mime_type IS NOT NULL AND byte_size IS NOT NULL)
  ),
  ADD CHECK (component_id IS NULL OR item_id IS NOT NULL),
  ADD FOREIGN KEY (company_id, item_id) REFERENCES product_items,
  ADD FOREIGN KEY (company_id, component_id, item_id) REFERENCES item_components (company_id, id, item_id);
CREATE INDEX images_item_idx ON image_metadata (company_id, item_id);
