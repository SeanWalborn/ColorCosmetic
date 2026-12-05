import { useEffect, useState, type FormEvent } from 'react';
import { accountApi, accountUrl, type CompanyRole } from '../api/accounts';

type Resource = 'items' | 'components' | 'colors' | 'selections' | 'suppliers' | 'factories' | 'formulas' | 'samples' | 'revisions' | 'images';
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
  ] },
  components: { label: 'Components', fields: [
    reference('item_id', 'Product item', 'items', false, true), required('name', 'Component name'), ...documentation,
  ] },
  colors: { label: 'Color Library', fields: [
    required('internal_code', 'Internal color code'), required('name', 'Color name'),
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
    { key: 'ingredients', label: 'Ingredients, one per line (name | description)', kind: 'ingredients', optional: true },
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
  images: { label: 'Image references', fields: [
    required('description', 'Image description'), note('notes', 'Image notes'),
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
  return String(entry.name ?? entry.sample_number ?? entry.description ?? entry.id);
}

function displayValue(field: Field, value: unknown) {
  if (field.kind === 'ingredients' && Array.isArray(value)) {
    return value.map(ingredient => `${ingredient.name} | ${ingredient.description}`).join('\n');
  }
  if (field.kind === 'date' && value) return String(value).slice(0, 10);
  return String(value ?? '');
}

function toValue(field: Field, value: string) {
  if (field.kind === 'number') return Number(value);
  if (field.kind === 'ingredients') return value.split('\n').filter(line => line.trim()).map(line => {
    const [name, ...description] = line.split('|');
    return { name: name.trim(), description: description.join('|').trim() };
  });
  if (!value && (field.source || field.options || field.max === 7 || field.key === 'pantone')) return null;
  return value;
}

export default function CompanyCatalog({ companyId, role }: { companyId: string; role: CompanyRole }) {
  const base = `/companies/${companyId}`;
  const [resource, setResource] = useState<Resource>('items');
  const [data, setData] = useState<Partial<Record<Resource | 'projects', Entry[]>>>({});
  const [editing, setEditing] = useState<Entry | 'new'>();
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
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
    (resource !== 'revisions' || current.status !== 'approved' || field.key === 'status')));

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
      const result = await fetch(accountUrl(`${base}/catalog/images/${entry.id}/file`), {
        method: 'POST', credentials: 'include', body: file,
      });
      if (!result.ok) {
        const failure = await result.json().catch(() => null);
        throw new Error(failure?.error ?? 'Image upload failed.');
      }
      setData(previous => ({ ...previous, images: previous.images?.map(image =>
        image.id === entry.id ? { ...image, has_file: true } : image) }));
      setMessage('Image uploaded.');
    } catch (reason) {
      setError((reason as Error).message);
    } finally { setBusy(false); }
  }

  return <section className="section-block item-card">
    <h2>Product development</h2>
    <label>Record type<select value={resource} disabled={busy} onChange={event => {
      setResource(event.target.value as Resource);
      setEditing(undefined);
      setMessage('');
      setError('');
    }}>{resources.map(key => <option key={key} value={key}>{sections[key].label}</option>)}</select></label>
    {error && <p role="alert" className="form-error">{error}</p>}
    {message && <p role="status">{message}</p>}
    {resource === 'images' && <p>Add an image reference, then attach a JPEG, PNG, or WebP file up to 10 MB.</p>}
    {ready && role !== 'viewer' && <button className="secondary-button" disabled={busy} onClick={() => {
      setEditing('new'); setMessage(''); setError('');
    }}>Add record</button>}
    {editing && <form key={current?.id ?? 'new'} className="item-card item-fields" onSubmit={save}>
      <h3>{current ? 'Edit record' : 'New record'}</h3>
      {fields.map(field => {
        const value = displayValue(field, current?.[field.key]);
        const options = field.options?.filter(option =>
          option !== 'approved' || resource === 'items' || canApprove);
        return <label key={field.key}>{field.label}
          {field.source ? <select aria-label={field.label} name={field.key} defaultValue={value} required={!field.optional}>
            <option value="">{field.optional ? 'None' : 'Choose a record'}</option>
            {data[field.source]?.map(entry => <option key={entry.id} value={entry.id}>{entryLabel(entry)}</option>)}
          </select> : options ? <select aria-label={field.label} name={field.key} defaultValue={value || (field.optional ? '' : options[0])} required={!field.optional}>
            {field.optional && <option value="">None</option>}
            {options.map(option => <option key={option}>{option}</option>)}
          </select> : field.kind === 'notes' || field.kind === 'ingredients' ? <textarea name={field.key} maxLength={4000} defaultValue={value}/>
            : <input name={field.key} type={field.kind ?? 'text'} defaultValue={value} maxLength={field.max ?? 160}
              min={field.kind === 'number' ? 1 : undefined} max={field.kind === 'number' ? 9999 : undefined} required={!field.optional}/>}
        </label>;
      })}
      <div className="heading-actions">
        <button className="primary-button" disabled={busy}>Save record</button>
        <button className="secondary-button" type="button" disabled={busy} onClick={() => setEditing(undefined)}>Cancel</button>
      </div>
    </form>}
    {ready && !data[resource]?.length && <p>No records yet.</p>}
    <ul className="item-card-list">{data[resource]?.map(entry => <li className="item-card" key={entry.id}>
      <strong>{entryLabel(entry)}</strong>
      {resource === 'images' && (entry.has_file
        ? <a className="text-link" target="_blank" rel="noreferrer" href={accountUrl(`${base}/catalog/images/${entry.id}/file`)}>Open image</a>
        : role !== 'viewer' && <label>Attach image<input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy}
          onChange={event => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            if (file) void upload(entry, file);
          }}/></label>)}
      <details><summary>View details</summary><dl className="item-fields">
        {section.fields.filter(field => entry[field.key] !== null && entry[field.key] !== '').map(field =>
          <div key={field.key}><dt>{field.label}</dt><dd>{
            field.source
              ? data[field.source]?.filter(linked => linked.id === entry[field.key]).map(entryLabel).join('') || 'Linked record unavailable'
              : displayValue(field, entry[field.key])
          }</dd></div>)}
      </dl></details>
      {role !== 'viewer' && (entry.status !== 'approved' || canApprove || resource === 'items') &&
        <button className="secondary-button" disabled={busy} onClick={() => { setEditing(entry); setError(''); setMessage(''); }}>Edit record</button>}
    </li>)}</ul>
  </section>;
}
