ALTER TABLE formulas
  ADD COLUMN supplier_id uuid,
  ADD COLUMN factory_id uuid,
  ADD FOREIGN KEY (company_id, supplier_id) REFERENCES suppliers,
  ADD FOREIGN KEY (company_id, factory_id) REFERENCES factories;

CREATE INDEX formulas_supplier_idx ON formulas (company_id, supplier_id);
CREATE INDEX formulas_factory_idx ON formulas (company_id, factory_id);
