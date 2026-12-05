import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { hexToRgb, normalizeHex, rgbToHex } from '../utils/color';
import CompanyHistory, { ComparisonTable } from './CompanyHistory';
import { accountApi, accountUrl, type CompanyRole } from '../api/accounts';

type Resource = 'items' | 'components' | 'colors' | 'selections' | 'suppliers' | 'factories' | 'formulas' | 'samples' | 'revisions' | 'images' | 'runs' | 'references' | 'documents';
type Entry = { id: string } & Record<string, unknown>;
type Field = {
  key: string;
  label: string;
  kind?: 'text' | 'notes' | 'number' | 'date' | 'ingredients';
  source?: Resource | 'projects';
  options?: string[];
  optional?: boolean;
  fixed?: boolean;
  max?: number;
};

const required = (key: string, label: string): Field => ({ key, label });
const note = (key: string, label: string): Field => ({ key, label, kind: 'notes', optional: true });
const reference = (key: string, label: string, source: Field['source'], optional = false, fixed = false): Field =>
  ({ key, label, source, optional, fixed });
const sampleStatus = ['submitted', 'under_review', 'revision_requested', 'approved', 'rejected'];
const sampleStatusField = { key: 'status', label: 'Status', options: sampleStatus };
const documentation = [note('description', 'Description'), note('packaging', 'Packaging specifications'), note('production_notes', 'Development and production notes')];

const sections: Record<Resource, { label: string; fields: Field[] }> = {
  items: { label: 'Product items', fields: [
    reference('project_id', 'Project', 'projects'), required('item_number', 'Item number'), required('name', 'Product name'),
    required('category', 'Category'), { key: 'status', label: 'Status', options: ['development', 'review', 'approved', 'production'] }, ...documentation,
    { key: 'quantity', label: 'Quantity', kind: 'number', optional: true },
    note('vessel_details', 'Vessel details'), note('reference_notes', 'Prior product and color references'),
  ] },
  components: { label: 'Components', fields: [
    reference('item_id', 'Product item', 'items', false, true), required('name', 'Component name'), ...documentation,
  ] },
  colors: { label: 'Color Library', fields: [
    required('internal_code', 'Internal color code'), required('name', 'Color name'), note('category', 'Product category'),
    { key: 'pantone', label: 'Pantone', optional: true }, { key: 'target_hex', label: 'Target HEX', optional: true, max: 7 },
  ] },
  selections: { label: 'Shade selections', fields: [
    reference('item_id', 'Product item', 'items', false, true), { key: 'selection_number', label: 'Shade number', kind: 'number' },
    required('name', 'Shade name'), reference('library_color_id', 'Library color', 'colors'),
    reference('component_id', 'Component', 'components', true), reference('formula_id', 'Formula version', 'formulas', true),
    reference('supplier_id', 'Supplier', 'suppliers', true), reference('factory_id', 'Factory', 'factories', true), sampleStatusField,
  ] },
  formulas: { label: 'Formulations', fields: [
    required('code', 'Formula code'), required('version', 'Version'),
    reference('supplier_id', 'Formula supplier', 'suppliers', true), reference('factory_id', 'Formula factory', 'factories', true),
    { key: 'ingredients', label: 'Ingredients', kind: 'ingredients', optional: true },
    note('notes', 'Formula notes'),
  ] },
  suppliers: { label: 'Suppliers', fields: [required('name', 'Supplier name')] },
  factories: { label: 'Factories', fields: [required('name', 'Factory name'), reference('supplier_id', 'Supplier', 'suppliers', true)] },
  samples: { label: 'Factory samples', fields: [
    required('sample_number', 'Sample number'), required('product_type', 'Product type'),
    reference('library_color_id', 'Library color', 'colors', false, true),
    reference('selection_id', 'Shade selection', 'selections', true), reference('factory_id', 'Factory', 'factories', false, true),
  ] },
  revisions: { label: 'Sample revisions', fields: [
    reference('sample_id', 'Factory sample', 'samples', false, true), { key: 'sample_date', label: 'Sample date', kind: 'date' },
    reference('formula_id', 'Formula version', 'formulas'), reference('supplier_id', 'Supplier', 'suppliers', true),
    { key: 'approximate_hex', label: 'Approximate HEX', optional: true, max: 7 },
    { key: 'appearance', label: 'Appearance', optional: true, options: ['too_pink', 'too_brown', 'too_dark', 'too_light', 'too_saturated', 'matches_reference'] },
    note('notes', 'Revision notes'), sampleStatusField,
  ] },
  references: { label: 'Product references', fields: [
    reference('item_id', 'Product item', 'items', false, true),
    required('source_text', 'Earlier product number or source text'),
    reference('target_item_id', 'Confirmed earlier product', 'items', true),
    { key: 'relationship', label: 'Relationship', options: ['reference', 'reuse_colors', 'packaging', 'supersedes'] },
    note('notes', 'Reference notes'),
  ] },
  documents: { label: 'Manufacturing documents', fields: [
    required('filename', 'Filename'), required('description', 'Document description'), note('notes', 'Document notes'),
    reference('item_id', 'Product item', 'items', true), reference('component_id', 'Component', 'components', true),
    reference('factory_id', 'Factory', 'factories', true), reference('run_id', 'Production run', 'runs', true),
  ] },
  runs: { label: 'Production runs', fields: [
    reference('item_id', 'Product item', 'items', false, true), required('batch_reference', 'Batch reference'),
    { key: 'manufactured_on', label: 'Manufacturing date', kind: 'date' },
    { key: 'status', label: 'Status', options: ['planned', 'scheduled', 'in_production', 'completed', 'cancelled'] },
    reference('factory_id', 'Factory', 'factories', true), reference('library_color_id', 'Library color', 'colors', true),
    reference('formula_id', 'Formula version', 'formulas', true), reference('sample_revision_id', 'Sample revision', 'revisions', true),
    note('notes', 'Batch notes'),
  ] },
  images: { label: 'Image references', fields: [
    required('description', 'Image description'), note('notes', 'Image notes'),
    reference('production_run_id', 'Production run', 'runs', true), reference('factory_sample_id', 'Factory sample', 'samples', true),
    reference('item_id', 'Product item', 'items', true), reference('component_id', 'Component', 'components', true),
    reference('library_color_id', 'Library color', 'colors', true), reference('selection_id', 'Shade selection', 'selections', true),
    reference('sample_revision_id', 'Sample revision', 'revisions', true),
    reference('supplier_id', 'Supplier', 'suppliers', true), reference('factory_id', 'Factory', 'factories', true),
  ] },
};

const resources = Object.keys(sections) as Resource[];
function entryLabel(entry: Entry) {
  if ('item_number' in entry) return `${entry.item_number} · ${entry.name}`;
  if ('internal_code' in entry) return `${entry.internal_code} · ${entry.name}`;
  if ('version' in entry) return `${entry.code} · v${entry.version}`;
  if ('revision_number' in entry) return `Revision ${entry.revision_number} · ${String(entry.sample_date).slice(0, 10)}`;
  return String(entry.name ?? entry.sample_number ?? entry.batch_reference ?? entry.source_text ?? entry.filename ?? entry.description ?? entry.id);
}

function displayValue(field: Field, value: unknown) {
  if (field.kind === 'ingredients' && Array.isArray(value)) {
    return value.map(ingredient => `${ingredient.name}${ingredient.special ? ' (special)' : ''} | ${ingredient.description}`).join('\n');
  }
  if (field.kind === 'date' && value) return String(value).slice(0, 10);
  return String(value ?? '');
}

function toValue(field: Field, value: string) {
  if (field.kind === 'number') return !value && field.optional ? null : Number(value);
  if (field.kind === 'ingredients') return JSON.parse(value || '[]');
  if (!value && (field.source || field.options || field.max === 7 || field.key === 'pantone')) return null;
  return value;
}

type Ingredient = { name: string; description: string; special?: boolean };
function FormulaIngredients({ initial }: { initial: Ingredient[] }) {
  const [ingredients, setIngredients] = useState(initial);
  function change(index: number, update: Partial<Ingredient>) {
    setIngredients(previous => previous.map((ingredient, i) => i === index ? { ...ingredient, ...update } : ingredient));
  }
  return <fieldset><legend>Ingredients</legend>
    <input type="hidden" name="ingredients" value={JSON.stringify(ingredients)}/>
    {ingredients.map((ingredient, index) => <div className="item-card" key={index}>
      <label>Ingredient name<input required maxLength={160} value={ingredient.name}
        onChange={event => change(index, { name: event.target.value })}/></label>
      <label>Ingredient notes<textarea maxLength={4000} value={ingredient.description}
        onChange={event => change(index, { description: event.target.value })}/></label>
      <label><input type="checkbox" checked={Boolean(ingredient.special)}
        onChange={event => change(index, { special: event.target.checked })}/> Special ingredient</label>
      <button type="button" className="secondary-button" onClick={() =>
        setIngredients(previous => previous.filter((_, i) => i !== index))}>Remove ingredient</button>
    </div>)}
    <button type="button" className="secondary-button" disabled={ingredients.length >= 30}
      onClick={() => setIngredients(previous => [...previous, { name: '', description: '', special: false }])}>Add ingredient</button>
  </fieldset>;
}

function ColorValue({ name, initial }: { name: string; initial: string }) {
  const [hex, setHex] = useState(initial);
  const [rgb, setRgb] = useState(() => initial ? hexToRgb(initial).map(String) : ['', '', '']);
  function update(value: string) {
    setHex(value);
    const normalized = normalizeHex(value);
    setRgb(normalized ? hexToRgb(normalized).map(String) : ['', '', '']);
  }
  return <fieldset><legend>Target color</legend>
    <label>Visual swatch<input type="color" value={normalizeHex(hex) ?? '#000000'} onChange={event => update(event.target.value)}/></label>
    <label>Target HEX<input name={name} value={hex} pattern="#[A-Fa-f0-9]{6}" maxLength={7}
      onChange={event => update(event.target.value)}/></label>
    {['Red', 'Green', 'Blue'].map((channel, index) => <label key={channel}>{channel}<input type="number" min={0} max={255}
      value={rgb[index]} required={rgb.some(Boolean)} onChange={event => {
        const next = rgb.map((value, i) => i === index ? event.target.value : value);
        setRgb(next); setHex(rgbToHex(next) ?? '');
      }}/></label>)}
  </fieldset>;
}

export default function CompanyCatalog({ companyId, role, initialResource, focus, project, reuse }: {
  companyId: string; role: CompanyRole; initialResource?: string; focus?: string; project?: string; reuse?: { item: string; color: string };
}) {
  const base = `/companies/${companyId}`;
  const [resource, setResource] = useState<Resource>(resources.includes(initialResource as Resource) ? initialResource as Resource : 'items');
  const [data, setData] = useState<Partial<Record<Resource | 'projects', Entry[]>>>({});
  const [editing, setEditing] = useState<Entry | 'new' | undefined>(() => reuse && role !== 'viewer' ? 'new' : undefined);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [query, setQuery] = useState('');
  const [referenceQuery, setReferenceQuery] = useState('');
  const [filter, setFilter] = useState('');
  const [sort, setSort] = useState('recent');
  const [compared, setCompared] = useState<string[]>([]);
  const [error, setError] = useState('');
  const section = sections[resource];
  const canApprove = role === 'administrator' || role === 'manager';

  useEffect(() => {
    let active = true;
    Promise.all([
      accountApi<Entry[]>(`${base}/projects`).then(records => ['projects', records] as const),
      ...resources.map(key => accountApi<Entry[]>(`${base}/catalog/${key}`).then(records => [key, records] as const)),
    ]).then(results => { if (active) { setData(Object.fromEntries(results)); setReady(true); } })
      .catch(reason => { if (active) setError((reason as Error).message); });
    return () => { active = false; };
  }, [base]);

  const current = editing === 'new' ? undefined : editing;
  const fields = section.fields.filter(field => !current || (!field.fixed &&
    (resource !== 'revisions' || field.key === 'status')));

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = new FormData(event.currentTarget);
    const body = Object.fromEntries(fields.map(field => [field.key, toValue(field, String(input.get(field.key) ?? ''))]));
    setBusy(true);
    setMessage('');
    setError('');
    try {
      const record = await accountApi<Entry>(`${base}/catalog/${resource}${current ? `/${current.id}` : ''}`, {
        method: current ? 'PATCH' : 'POST', body,
      });
      setData(previous => ({
        ...previous,
        [resource]: current
          ? previous[resource]?.map(item => item.id === current.id ? record : item)
          : [...(previous[resource] ?? []), record],
      }));
      setEditing(undefined);
      setMessage('Record saved.');
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function upload(entry: Entry, file: File) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const result = await fetch(accountUrl(`${base}/catalog/${resource}/${entry.id}/file`), {
        method: 'POST', credentials: 'include', body: file,
        headers: resource === 'documents' ? { 'Content-Type': 'application/octet-stream' } : undefined,
      });
      if (!result.ok) {
        const failure = await result.json().catch(() => null);
        throw new Error(failure?.error ?? 'Image upload failed.');
      }
      const updated = await accountApi<Entry>(`${base}/catalog/${resource}/${entry.id}`);
      setData(previous => ({ ...previous, [resource]: previous[resource]?.map(row =>
        row.id === entry.id ? updated : row) }));
      setMessage(resource === 'documents' ? 'Document uploaded.' : 'Image uploaded.');
    } catch (reason) {
      setError((reason as Error).message);
    } finally { setBusy(false); }
  }

  function labelFor(field: Field, value: unknown) {
    return field.source ? data[field.source]?.find(linked => linked.id === value)
      : undefined;
  }

  async function remove(entry: Entry) {
    if (!window.confirm(`Remove ${entryLabel(entry)} from the company workspace?`)) return;
    setBusy(true);
    setError('');
    try {
      await accountApi(`${base}/workspace/${resource}/${entry.id}`, { method: 'DELETE' });
      setData(previous => ({ ...previous, [resource]: previous[resource]?.filter(value => value.id !== entry.id) }));
      setMessage('Record removed.');
    } catch (reason) { setError((reason as Error).message); }
    finally { setBusy(false); }
  }

  const records = data[resource] ?? [];
  const options = [...new Set(records.map(entry => String(entry.status ?? entry.category ?? entry.sample_revision_id ?? '')).filter(Boolean))];
  const results = records.filter(entry => (!focus || entry.id === focus) && (!project || resource !== 'items' || entry.project_id === project) &&
    (!filter || [entry.status, entry.category, entry.sample_revision_id].includes(filter)) &&
    [entryLabel(entry), ...section.fields.map(field => {
      const related = labelFor(field, entry[field.key]);
      return related ? entryLabel(related) : displayValue(field, entry[field.key]);
    })].some(value => value.toLowerCase().includes(query.trim().toLowerCase())));
  if (sort === 'name') results.sort((a, b) => entryLabel(a).localeCompare(entryLabel(b), undefined, { numeric: true }));
  else results.reverse();

  const comparisonRecords = compared.flatMap(id => {
    const record = records.find(entry => entry.id === id);
    if (!record) return [];
    const revision = resource === 'samples' ? data.revisions?.filter(entry => entry.sample_id === id)
      .sort((a, b) => Number(b.revision_number) - Number(a.revision_number))[0] : record;
    return [{ record, revision }];
  });
  const comparisonFields = resource === 'samples'
    ? [...section.fields, ...sections.revisions.fields.filter(field => field.key !== 'sample_id')]
    : section.fields.filter(field => field.key !== 'sample_id');

  function fileLink(image: Entry) {
    return accountUrl(`${base}/catalog/images/${image.id}/file`);
  }

  function sampleRevisions(sampleId: string) {
    return (data.revisions ?? []).filter(revision => revision.sample_id === sampleId)
      .sort((a, b) => Number(b.revision_number) - Number(a.revision_number));
  }

  return <section className="section-block item-card">
    <h2>Product development</h2>
    <label>Record type<select value={resource} disabled={busy} onChange={event => {
      setResource(event.target.value as Resource);
      setEditing(undefined);
      setMessage('');
      setError('');
      setFilter('');
      setCompared([]);
      setReferenceQuery('');
    }}>{resources.map(key => <option key={key} value={key}>{sections[key].label}</option>)}</select></label>
    {project && resource === 'items' && <p>Project · {String(data.projects?.find(entry => entry.id === project)?.name ?? 'Unavailable')}</p>}
    {focus && <Link to={`?section=catalog&resource=${resource}`}>View all {section.label.toLowerCase()}</Link>}
    <div className="heading-actions workspace-filters">
      <label>Search records<input type="search" value={query} onChange={event => setQuery(event.target.value)}/></label>
      {!!options.length && <label>{resource === 'images' ? 'Filter by revision' : 'Filter records'}<select value={filter} onChange={event => setFilter(event.target.value)}>
        <option value="">All</option>{options.map(option => <option key={option} value={option}>
          {resource === 'images' ? entryLabel(data.revisions?.find(entry => entry.id === option) ?? { id: option }) : option}
        </option>)}</select></label>}
      <label>Sort records<select value={sort} onChange={event => setSort(event.target.value)}>
        <option value="recent">Newest first</option><option value="name">Name or number</option>
      </select></label>
    </div>
    {!ready && !error && <p role="status">Loading product records…</p>}
    {error && <p role="alert" className="form-error">{error}</p>}
    {message && <p role="status">{message}</p>}
    {resource === 'references' && <p>Keep the source text and confirm the related record when a match is available.</p>}
    {resource === 'documents' && <p>Add a document reference, then attach a matching PDF, PPTX, DOCX, or XLSX up to 20 MB.</p>}
    {resource === 'images' && <p>Add an image reference, then attach a JPEG, PNG, or WebP file up to 10 MB.</p>}
    {ready && role !== 'viewer' && <button className="secondary-button" disabled={busy} onClick={() => {
      setEditing('new'); setMessage(''); setError('');
    }}>Add record</button>}
    {ready && editing && <form key={current?.id ?? 'new'} className="item-card item-fields" onSubmit={save}>
      <h3>{current ? 'Edit record' : 'New record'}</h3>
      {resource === 'references' && <label>Find earlier product<input type="search" value={referenceQuery}
        placeholder="Search by item number or name" onChange={event => setReferenceQuery(event.target.value)}/></label>}
      {fields.map(field => {
        const reuseValue = reuse && resource === 'selections'
          ? field.key === 'item_id' ? reuse.item : field.key === 'library_color_id' ? reuse.color
            : field.key === 'selection_number' ? 1 + Math.max(0, ...(data.selections ?? [])
              .filter(selection => selection.item_id === reuse.item).map(selection => Number(selection.selection_number))) : undefined
          : undefined;
        const value = displayValue(field, current?.[field.key] ?? (field.key === 'project_id' ? project : reuseValue));
        if (field.kind === 'ingredients') return <FormulaIngredients key={field.key}
          initial={Array.isArray(current?.ingredients) ? current.ingredients as Ingredient[] : []}/>;
        if (field.key === 'target_hex') return <ColorValue key={field.key} name={field.key} initial={value}/>;
        const options = field.options?.filter(option =>
          option !== 'approved' || canApprove);
        return <label key={field.key}>{field.label}
          {field.source ? <select aria-label={field.label} name={field.key} defaultValue={value} required={!field.optional}>
            <option value="">{field.optional ? 'None' : 'Choose a record'}</option>
            {data[field.source]?.filter(entry => field.key !== 'target_item_id' || entry.id === value ||
              entryLabel(entry).toLowerCase().includes(referenceQuery.trim().toLowerCase())).map(entry => <option key={entry.id} value={entry.id}>{entryLabel(entry)}</option>)}
          </select> : options ? <select aria-label={field.label} name={field.key} defaultValue={value || (field.optional ? '' : options[0])} required={!field.optional}>
            {field.optional && <option value="">None</option>}
            {options.map(option => <option key={option}>{option}</option>)}
          </select> : field.kind === 'notes' ? <textarea name={field.key} maxLength={4000} defaultValue={value}/>
            : <input name={field.key} type={field.kind ?? 'text'} defaultValue={value} maxLength={field.max ?? 160}
              min={field.key === 'quantity' ? 0 : field.kind === 'number' ? 1 : undefined} max={field.key === 'quantity' ? 2147483647 : field.kind === 'number' ? 9999 : undefined} required={!field.optional}/>}
        </label>;
      })}
      <div className="heading-actions">
        <button className="primary-button" disabled={busy}>Save record</button>
        <button className="secondary-button" type="button" disabled={busy} onClick={() => setEditing(undefined)}>Cancel</button>
      </div>
    </form>}
    {ready && !results.length && <p>{records.length ? 'No matching records.' : 'No records yet.'}</p>}
    {comparisonRecords.length > 1 && <section className="item-card">
      <h3>{resource === 'samples' ? 'Factory sample comparison' : 'Revision comparison'}</h3>
      <p>Digital swatches are approximations. Confirm physical color against the reference.</p>
      <ComparisonTable columns={comparisonRecords.map(({ record }) => entryLabel(record))}
        rows={comparisonFields.map(field => ({
          label: field.label,
          values: comparisonRecords.map(({ record, revision }) => {
            const owner = field.key in record ? record : revision;
            const related = labelFor(field, owner?.[field.key]);
            return related ? entryLabel(related) : displayValue(field, owner?.[field.key]) || '—';
          }),
        }))}/>
    </section>}
    <ul className="item-card-list">{results.map(entry => <li className="item-card" key={entry.id}>
      <strong>{entryLabel(entry)}</strong>
      {typeof entry.target_hex === 'string' && <span className="item-swatch workspace-color-swatch" style={{ backgroundColor: entry.target_hex }}
        aria-label={`Approximate swatch ${entry.target_hex}`}/>}
      {(resource === 'samples' || resource === 'revisions') && <label><input type="checkbox" checked={compared.includes(entry.id)}
        onChange={event => setCompared(previous => event.target.checked ? [...previous, entry.id].slice(-4) : previous.filter(id => id !== entry.id))}/> Compare {entryLabel(entry)}</label>}
      {resource === 'images' && (entry.has_file
        ? <a className="text-link" target="_blank" rel="noreferrer" href={accountUrl(`${base}/catalog/images/${entry.id}/file`)}>
          <img className="workspace-thumbnail" loading="lazy" crossOrigin="use-credentials" src={accountUrl(`${base}/catalog/images/${entry.id}/file`)} alt={String(entry.description)}/>
          Open image</a>
        : role !== 'viewer' && <label>Attach image<input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy}
          onChange={event => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            if (file) void upload(entry, file);
          }}/></label>)}
      {resource === 'documents' && (entry.has_file
        ? <div className="heading-actions">
          {entry.mime_type === 'application/pdf' && <a className="text-link" target="_blank" rel="noreferrer"
            href={accountUrl(`${base}/catalog/documents/${entry.id}/file?view=1`)}>View PDF</a>}
          <a className="text-link" href={accountUrl(`${base}/catalog/documents/${entry.id}/file`)}>Download document</a>
        </div>
        : role !== 'viewer' && <label>Attach document<input type="file" accept=".pdf,.pptx,.docx,.xlsx" disabled={busy}
          onChange={event => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            if (file) void upload(entry, file);
          }}/></label>)}
      {resource === 'references' && !entry.target_item_id && <p>Unresolved reference</p>}
      {resource === 'references' && !!entry.target_item_id && <details>
        <summary>Colors on the earlier product</summary>
        <ul>{data.selections?.filter(selection => selection.item_id === entry.target_item_id).map(selection => <li key={selection.id}>
          <Link to={`?section=catalog&resource=colors&record=${selection.library_color_id}`}>{entryLabel(selection)}</Link>
          {role !== 'viewer' && <> · <Link to={`?section=catalog&resource=selections&reuseItem=${entry.item_id}&reuseColor=${selection.library_color_id}`}>Reuse color on this product</Link></>}
        </li>)}</ul>
        {!data.selections?.some(selection => selection.item_id === entry.target_item_id) && <p>The earlier product has no shade selections.</p>}
      </details>}

      <details><summary>View details</summary><dl className="item-fields">
        {section.fields.filter(field => entry[field.key] !== null && entry[field.key] !== '').map(field =>
          <div key={field.key}><dt>{field.label}</dt><dd>{
            field.source
              ? labelFor(field, entry[field.key]) && field.source !== 'projects'
                ? <Link to={`?section=catalog&resource=${field.source}&record=${entry[field.key]}`}>{entryLabel(labelFor(field, entry[field.key])!)}</Link>
                : labelFor(field, entry[field.key]) ? <Link to="?section=projects">{entryLabel(labelFor(field, entry[field.key])!)}</Link> : 'Linked record unavailable'
              : displayValue(field, entry[field.key])
          }</dd></div>)}
      </dl></details>
      {resource === 'items' && <details><summary>Components and shades</summary>
        <ul>{(['components', 'selections', 'runs', 'references', 'documents'] as const).flatMap(type =>
          data[type]?.filter(linked => linked.item_id === entry.id).map(linked => <li key={linked.id}>
            <Link to={`?section=catalog&resource=${type}&record=${linked.id}`}>{entryLabel(linked)}</Link>
          </li>) ?? [])}</ul>
      </details>}
      {(['components', 'factories', 'runs'] as Resource[]).includes(resource) && (() => {
        const field = resource === 'components' ? 'component_id' : resource === 'factories' ? 'factory_id' : 'run_id';
        const documents = data.documents?.filter(document => document[field] === entry.id) ?? [];
        return documents.length > 0 && <details><summary>Manufacturing documents</summary>
          <ul>{documents.map(document => <li key={document.id}><Link to={`?section=catalog&resource=documents&record=${document.id}`}>
            {entryLabel(document)}</Link></li>)}</ul></details>;
      })()}
      {resource === 'samples' && <details><summary>Sample revisions</summary>
        <ul>{sampleRevisions(entry.id).map(revision => <li key={revision.id}>
          <Link to={`?section=catalog&resource=revisions&record=${revision.id}`}>{entryLabel(revision)}</Link> · {String(revision.status)}
        </li>)}</ul>
      </details>}
      {['items', 'components', 'colors', 'samples', 'revisions', 'runs'].includes(resource) && (() => {
        const field = { items: 'item_id', components: 'component_id', colors: 'library_color_id',
          samples: 'factory_sample_id', revisions: 'sample_revision_id', runs: 'production_run_id' }[resource as 'items' | 'components' | 'colors' | 'samples' | 'revisions' | 'runs'];
        const images = data.images?.filter(image => image.has_file && image[field] === entry.id) ?? [];
        return images.length > 0 && <details><summary>Reference photographs</summary>
          <div className="sample-grid">{images.map(image => <a key={image.id} href={fileLink(image)} target="_blank" rel="noreferrer">
            <img className="workspace-thumbnail" loading="lazy" crossOrigin="use-credentials" src={fileLink(image)} alt={String(image.description)}/>
            {String(image.description)}
          </a>)}</div>
        </details>;
      })()}
      {resource === 'colors' && <details><summary>Product uses</summary>
        <ul>{data.selections?.filter(shade => shade.library_color_id === entry.id).map(shade => <li key={shade.id}>
          <Link to={`?section=catalog&resource=items&record=${shade.item_id}`}>{entryLabel(data.items?.find(item => item.id === shade.item_id) ?? shade)}</Link>
          {' · '}{entryLabel(shade)}{shade.component_id ? ` · ${data.components?.find(component => component.id === shade.component_id)?.name ?? ''}` : ''}
        </li>)}</ul>
      </details>}
      <CompanyHistory companyId={companyId} resource={resource} record={entry.id}/>
      {canApprove && ['items', 'colors', 'images'].includes(resource) && <button className="secondary-button" disabled={busy}
        onClick={() => void remove(entry)}>Remove record</button>}
      {role !== 'viewer' && (entry.status !== 'approved' || canApprove) &&
        <button className="secondary-button" disabled={busy} onClick={() => { setEditing(entry); setError(''); setMessage(''); }}>Edit record</button>}
    </li>)}</ul>
  </section>;
}
