import { useEffect, useState, type FormEvent } from 'react';
import { accountApi, accountUrl, type CompanyRole } from '../api/accounts';
import StatusBadge from './StatusBadge';

type Scope = 'project' | 'item' | 'colors';
type Row = { id: string } & Record<string, unknown>;
type Saved = { id: string; title: string; scope: Scope; created_at: string };
type Snapshot = { id?: string; generated_at?: string; sections?: string[]; title: string; company: string; items: Row[]; shades: Row[]; colors: Row[]; revisions: Row[]; images: Row[] };
const sections = {
  items: 'Product specifications', shades: 'Shade selections and formulations',
  colors: 'Library colors', revisions: 'Factory sample history', images: 'Reference photographs',
} as const;
const fields: Record<Exclude<keyof typeof sections, 'images'>, string[]> = {
  items: ['item_number', 'name', 'category', 'status', 'quantity', 'description', 'packaging', 'vessel_details', 'production_notes'],
  shades: ['item_number', 'name', 'component', 'library_name', 'internal_code', 'pantone', 'target_hex', 'formula_code', 'formula_version',
    'ingredients', 'formula_notes', 'formula_supplier', 'formula_factory', 'supplier', 'factory', 'status'],
  colors: ['internal_code', 'name', 'pantone', 'target_hex', 'category'],
  revisions: ['color', 'factory', 'sample_number', 'revision_number', 'sample_date', 'formula_code', 'formula_version',
    'approximate_hex', 'appearance', 'notes', 'author', 'status', 'approved_by', 'approved_at'],
};

export default function CompanyReports({ companyId, role }: { companyId: string; role: CompanyRole }) {
  const base = `/companies/${companyId}`;
  const [projects, setProjects] = useState<Row[]>([]);
  const [items, setItems] = useState<Row[]>([]);
  const [scope, setScope] = useState<Scope>('project');
  const [record, setRecord] = useState('');
  const [report, setReport] = useState<Snapshot>();
  const [include, setInclude] = useState(() => Object.keys(sections));
  const [error, setError] = useState('');
  const [saved, setSaved] = useState<Saved[]>([]);
  const [notice, setNotice] = useState('');
  const canExport = role === 'administrator' || role === 'manager';
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    Promise.all([accountApi<Row[]>(base + '/projects'), accountApi<Row[]>(base + '/catalog/items'), accountApi<Saved[]>(base + '/saved-reports')])
      .then(([projects, items, saved]) => { if (active) { setProjects(projects); setItems(items); setSaved(saved); } })
      .catch(reason => { if (active) setError((reason as Error).message); });
    return () => { active = false; };
  }, [base]);

  async function generate(event: FormEvent) {
    event.preventDefault();
    setBusy(true); setError(''); setNotice(''); setReport(undefined);
    try {
      const query = new URLSearchParams(record ? { scope, record } : { scope });
      setReport(await accountApi<Snapshot>(base + '/workspace-report?' + query));
    } catch (reason) { setError((reason as Error).message); }
    finally { setBusy(false); }
  }

  async function print() {
    setBusy(true); setError('');
    try {
      const query = new URLSearchParams(record ? { scope, record, export: '1' } : { scope, export: '1' });
      if (report?.id) await accountApi(base + '/saved-reports/' + report.id + '/export');
      else await accountApi(base + '/workspace-report?' + query);
      window.print();
    } catch (reason) { setError((reason as Error).message); }
    finally { setBusy(false); }
  }

  async function archive() {
    setBusy(true); setError(''); setNotice('');
    try {
      const saved = await accountApi<Snapshot>(base + '/workspace-report', {
        method: 'POST', body: { scope, ...(record ? { record } : {}), sections: include },
      });
      setReport(saved);
      setSaved(await accountApi<Saved[]>(base + '/saved-reports'));
      setNotice('Report snapshot saved.');
    } catch (reason) { setError((reason as Error).message); }
    finally { setBusy(false); }
  }

  async function openSaved(id: string) {
    setBusy(true); setError(''); setNotice('');
    try {
      const snapshot = await accountApi<Snapshot>(`${base}/saved-reports/${id}`);
      setReport(snapshot);
    } catch (reason) { setError((reason as Error).message); }
    finally { setBusy(false); }
  }

  return <section className="section-block">
    <div className="reports-screen-controls">
      <h2>Company reports</h2>
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert" className="form-error">{error}</p>}
      <form className="item-card item-fields" onSubmit={generate}>
        <label>Report type<select aria-label="Report type" value={scope} onChange={event => {
          setScope(event.target.value as Scope); setRecord(''); setReport(undefined);
        }}><option value="project">Project</option><option value="item">Product specification</option><option value="colors">Color library and samples</option></select></label>
        {scope !== 'colors' && <label>Report source<select aria-label="Report source" required value={record} onChange={event => {
          setRecord(event.target.value); setReport(undefined);
        }}><option value="">Choose a record</option>{(scope === 'project' ? projects : items).map(row => <option key={row.id} value={row.id}>
          {String(row.item_number ? `${row.item_number} · ${row.name}` : row.name)}
        </option>)}</select></label>}
        <fieldset><legend>Sections</legend>{Object.entries(sections).map(([key, label]) => <label key={key}>
          <input type="checkbox" checked={include.includes(key)} onChange={event =>
            setInclude(previous => event.target.checked ? [...previous, key] : previous.filter(section => section !== key))}/>{label}
        </label>)}</fieldset>
        <div className="heading-actions"><button className="primary-button" disabled={busy}>Generate company report</button>
          {canExport && <button type="button" disabled={busy || (scope !== 'colors' && !record) || !include.length}
            className="secondary-button" onClick={() => void archive()}>Generate and save snapshot</button>}
          {report && canExport && <button type="button" disabled={busy} className="secondary-button" onClick={() => void print()}>Print / Save PDF</button>}</div>
      </form>
      <section className="section-block">
        <h3>Saved reports</h3>
        {!saved.length ? <p>No saved reports.</p> : <ul className="item-card-list">{saved.map(entry => <li key={entry.id} className="item-card">
          <strong>{entry.title}</strong><time dateTime={entry.created_at}>{new Date(entry.created_at).toLocaleString()}</time>
          <div className="heading-actions"><button className="secondary-button" disabled={busy} onClick={() => void openSaved(entry.id)}>Open snapshot</button>
            {canExport && <a className="text-link" href={accountUrl(`${base}/saved-reports/${entry.id}/download`)}>Download report</a>}</div>
        </li>)}</ul>}
      </section>
    </div>
    {report && <article className="project-report company-print-report" aria-label="Company report">
      <h2>{report.title}</h2><p>{report.company}</p>{report.id && report.generated_at && <p>Saved snapshot · {new Date(report.generated_at).toLocaleString()}</p>}
      <p>Digital swatches are approximate. Confirm production color against physical references.</p>
      {(Object.keys(sections) as (keyof typeof sections)[]).filter(key => (report.id ? (report.sections ?? include) : include).includes(key)).map(key => <section key={key}>
        <h3>{sections[key]}</h3>
        {!report[key].length && <p>No records in this section.</p>}
        {report[key].map(row => key === 'images' ? <figure key={row.id} className="report-item">
          <img className="workspace-thumbnail" src={accountUrl(report.id ? `${base}/saved-reports/${report.id}/image/${row.id}` : `${base}/catalog/images/${row.id}/file`)} crossOrigin="use-credentials" alt={String(row.description)}/>
          <figcaption>{String(row.description)} {String(row.notes ?? '')}</figcaption>
        </figure> : <dl key={row.id} className="item-card item-fields report-item">
          {fields[key].filter(field => row[field] != null && row[field] !== '').map(field => <div key={field}>
            <dt>{field.replaceAll('_', ' ')}</dt>
            <dd>{field === 'status' ? <StatusBadge status={String(row[field])}/>
              : Array.isArray(row[field]) ? row[field].map((entry: { name: string; description: string; special?: boolean }) => `${entry.name}${entry.special ? ' (special)' : ''}: ${entry.description}`).join('; ')
              : <>{typeof row[field] === 'string' && /^#[a-f0-9]{6}$/i.test(String(row[field])) && <span className="item-swatch" style={{ backgroundColor: String(row[field]) }}/>}
                {String(row[field])}</>}</dd>
          </div>)}
        </dl>)}
      </section>)}
    </article>}
  </section>;
}
