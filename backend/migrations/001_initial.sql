CREATE TYPE company_role AS ENUM ('administrator', 'manager', 'developer', 'viewer');
CREATE TYPE project_status AS ENUM ('development', 'review', 'approved', 'production');
CREATE TYPE sample_status AS ENUM ('submitted', 'under_review', 'revision_requested', 'approved', 'rejected');

CREATE TABLE companies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (btrim(name) <> ''),
  email text NOT NULL,
  description text NOT NULL DEFAULT '',
  logo_object_key text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX companies_name_unique ON companies (lower(btrim(name)));

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  first_name text NOT NULL,
  last_name text NOT NULL,
  job_title text NOT NULL DEFAULT '',
  profile_object_key text,
  password_hash text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_email_unique ON users (lower(btrim(email)));

CREATE TABLE company_memberships (
  company_id uuid NOT NULL REFERENCES companies ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES users ON DELETE RESTRICT,
  role company_role NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, user_id)
);
CREATE INDEX memberships_user_idx ON company_memberships (user_id, company_id);

CREATE TABLE projects (
  company_id uuid NOT NULL REFERENCES companies ON DELETE RESTRICT,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  name text NOT NULL,
  category text NOT NULL,
  description text NOT NULL DEFAULT '',
  status project_status NOT NULL DEFAULT 'development',
  created_by uuid, updated_by uuid,
  PRIMARY KEY (company_id, id),
  FOREIGN KEY (company_id, created_by) REFERENCES company_memberships,
  FOREIGN KEY (company_id, updated_by) REFERENCES company_memberships
);
CREATE TABLE product_items (
  company_id uuid NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL,
  item_number text NOT NULL CHECK (btrim(item_number) <> ''),
  name text NOT NULL, category text NOT NULL, description text NOT NULL DEFAULT '',
  status project_status NOT NULL DEFAULT 'development',
  PRIMARY KEY (company_id, id),
  FOREIGN KEY (company_id, project_id) REFERENCES projects ON DELETE CASCADE
);
CREATE UNIQUE INDEX product_item_number_unique ON product_items (company_id, lower(btrim(item_number)));
CREATE INDEX items_project_idx ON product_items (company_id, project_id);

CREATE TABLE suppliers (
  company_id uuid NOT NULL REFERENCES companies ON DELETE RESTRICT,
  id uuid NOT NULL DEFAULT gen_random_uuid(), name text NOT NULL,
  PRIMARY KEY (company_id, id), UNIQUE (company_id, name)
);
CREATE TABLE factories (
  company_id uuid NOT NULL REFERENCES companies ON DELETE RESTRICT,
  id uuid NOT NULL DEFAULT gen_random_uuid(), name text NOT NULL,
  supplier_id uuid,
  PRIMARY KEY (company_id, id), UNIQUE (company_id, name),
  FOREIGN KEY (company_id, supplier_id) REFERENCES suppliers
);
CREATE INDEX factories_supplier_idx ON factories (company_id, supplier_id);
CREATE TABLE formulas (
  company_id uuid NOT NULL REFERENCES companies ON DELETE RESTRICT,
  id uuid NOT NULL DEFAULT gen_random_uuid(), code text NOT NULL, version text NOT NULL,
  notes text NOT NULL DEFAULT '',
  ingredients jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(ingredients) = 'array'),
  PRIMARY KEY (company_id, id), UNIQUE (company_id, code, version)
);
CREATE TABLE library_colors (
  company_id uuid NOT NULL REFERENCES companies ON DELETE RESTRICT,
  id uuid NOT NULL DEFAULT gen_random_uuid(), internal_code text NOT NULL, name text NOT NULL,
  pantone text,
  target_hex text CHECK (target_hex ~ '^#[0-9a-fA-F]{6}$'),
  PRIMARY KEY (company_id, id)
);
CREATE UNIQUE INDEX library_internal_code_unique ON library_colors (company_id, lower(btrim(internal_code)));
CREATE INDEX library_pantone_idx ON library_colors (company_id, lower(pantone));
CREATE TABLE item_color_selections (
  company_id uuid NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(),
  item_id uuid NOT NULL, selection_number integer NOT NULL CHECK (selection_number > 0),
  library_color_id uuid NOT NULL, name text NOT NULL,
  formula_id uuid, supplier_id uuid, factory_id uuid,
  status sample_status NOT NULL DEFAULT 'submitted',
  PRIMARY KEY (company_id, id),
  UNIQUE (company_id, item_id, selection_number),
  UNIQUE (company_id, id, library_color_id),
  FOREIGN KEY (company_id, item_id) REFERENCES product_items ON DELETE CASCADE,
  FOREIGN KEY (company_id, library_color_id) REFERENCES library_colors,
  FOREIGN KEY (company_id, formula_id) REFERENCES formulas,
  FOREIGN KEY (company_id, supplier_id) REFERENCES suppliers,
  FOREIGN KEY (company_id, factory_id) REFERENCES factories
);
CREATE INDEX selections_library_idx ON item_color_selections (company_id, library_color_id);

CREATE TABLE factory_samples (
  company_id uuid NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(),
  library_color_id uuid NOT NULL, selection_id uuid, factory_id uuid NOT NULL,
  sample_number text NOT NULL, product_type text NOT NULL,
  PRIMARY KEY (company_id, id),
  UNIQUE (company_id, factory_id, sample_number),
  FOREIGN KEY (company_id, library_color_id) REFERENCES library_colors,
  FOREIGN KEY (company_id, selection_id, library_color_id)
    REFERENCES item_color_selections (company_id, id, library_color_id)
);
ALTER TABLE factory_samples ADD FOREIGN KEY (company_id, factory_id) REFERENCES factories;
CREATE INDEX samples_library_idx ON factory_samples (company_id, library_color_id);
CREATE INDEX samples_selection_idx ON factory_samples (company_id, selection_id);
CREATE TABLE sample_revisions (
  company_id uuid NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(),
  sample_id uuid NOT NULL, revision_number integer NOT NULL CHECK (revision_number > 0),
  sample_date date NOT NULL, formula_id uuid NOT NULL, supplier_id uuid,
  approximate_hex text CHECK (approximate_hex ~ '^#[0-9a-fA-F]{6}$'),
  appearance text CHECK (appearance IN ('too_pink','too_brown','too_dark','too_light','too_saturated','matches_reference')),
  notes text NOT NULL DEFAULT '',
  status sample_status NOT NULL DEFAULT 'submitted',
  created_by uuid, updated_by uuid, approved_by uuid, approved_at timestamptz,
  CHECK (
    (status = 'approved' AND approved_by IS NOT NULL AND approved_at IS NOT NULL) OR
    (status <> 'approved' AND approved_by IS NULL AND approved_at IS NULL)
  ),
  PRIMARY KEY (company_id, id),
  UNIQUE (company_id, sample_id, revision_number),
  FOREIGN KEY (company_id, sample_id) REFERENCES factory_samples ON DELETE CASCADE,
  FOREIGN KEY (company_id, formula_id) REFERENCES formulas,
  FOREIGN KEY (company_id, supplier_id) REFERENCES suppliers,
  FOREIGN KEY (company_id, created_by) REFERENCES company_memberships,
  FOREIGN KEY (company_id, updated_by) REFERENCES company_memberships,
  FOREIGN KEY (company_id, approved_by) REFERENCES company_memberships
);
CREATE TABLE image_metadata (
  company_id uuid NOT NULL REFERENCES companies ON DELETE RESTRICT,
  id uuid NOT NULL DEFAULT gen_random_uuid(), object_key text NOT NULL UNIQUE,
  mime_type text NOT NULL CHECK (mime_type IN ('image/jpeg','image/png','image/webp')),
  byte_size integer NOT NULL CHECK (byte_size BETWEEN 1 AND 10485760),
  description text NOT NULL, notes text NOT NULL DEFAULT '',
  library_color_id uuid, selection_id uuid, sample_revision_id uuid,
  supplier_id uuid, factory_id uuid, uploaded_by uuid,
  CHECK (selection_id IS NULL OR library_color_id IS NOT NULL),
  PRIMARY KEY (company_id, id),
  FOREIGN KEY (company_id, library_color_id) REFERENCES library_colors,
  FOREIGN KEY (company_id, selection_id, library_color_id)
    REFERENCES item_color_selections (company_id, id, library_color_id),
  FOREIGN KEY (company_id, sample_revision_id) REFERENCES sample_revisions,
  FOREIGN KEY (company_id, supplier_id) REFERENCES suppliers,
  FOREIGN KEY (company_id, factory_id) REFERENCES factories,
  FOREIGN KEY (company_id, uploaded_by) REFERENCES company_memberships
);
CREATE INDEX images_library_idx ON image_metadata (company_id, library_color_id);
CREATE INDEX images_selection_idx ON image_metadata (company_id, selection_id);
CREATE INDEX images_sample_idx ON image_metadata (company_id, sample_revision_id);
CREATE TABLE reports (
  company_id uuid NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL, generated_by uuid NOT NULL, snapshot jsonb NOT NULL,
  PRIMARY KEY (company_id, id),
  FOREIGN KEY (company_id, project_id) REFERENCES projects,
  FOREIGN KEY (company_id, generated_by) REFERENCES company_memberships
);
CREATE INDEX reports_project_idx ON reports (company_id, project_id);
CREATE TABLE production_runs (
  company_id uuid NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(),
  item_id uuid NOT NULL, factory_id uuid, batch_reference text NOT NULL,
  manufactured_on date NOT NULL, notes text NOT NULL DEFAULT '',
  PRIMARY KEY (company_id, id),
  UNIQUE (company_id, item_id, batch_reference),
  FOREIGN KEY (company_id, item_id) REFERENCES product_items,
  FOREIGN KEY (company_id, factory_id) REFERENCES factories
);

CREATE FUNCTION set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = statement_timestamp();
  RETURN NEW;
END;
$$;

DO $$
DECLARE relation text;
BEGIN
  FOREACH relation IN ARRAY ARRAY[
    'projects','product_items','suppliers','factories','formulas','library_colors',
    'item_color_selections','factory_samples','sample_revisions','image_metadata',
    'reports','production_runs'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ADD created_at timestamptz NOT NULL DEFAULT now(), ADD updated_at timestamptz NOT NULL DEFAULT now()', relation);
  END LOOP;
  FOREACH relation IN ARRAY ARRAY[
    'companies','users','company_memberships','projects','product_items','suppliers',
    'factories','formulas','library_colors','item_color_selections','factory_samples',
    'sample_revisions','image_metadata','reports','production_runs'
  ] LOOP
    EXECUTE format('CREATE TRIGGER set_updated_at BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION set_updated_at()', relation);
  END LOOP;
END;
$$;
