import { useState } from 'react';
import { accountApi } from '../api/accounts';

interface HistoryEntry {
  id: string;
  action: string;
  recorded_at: string;
  previous: Record<string, unknown> | null;
  current: Record<string, unknown> | null;
  first_name: string | null;
  last_name: string | null;
}

export function ComparisonTable({ columns, rows }: {
  columns: string[]; rows: { label: string; values: string[] }[];
}) {
  return <div className="workspace-table-scroll"><table className="workspace-comparison">
    <thead><tr><th scope="col">Field</th>{columns.map((column, index) => <th scope="col" key={index}>{column}</th>)}</tr></thead>
    <tbody>{rows.map(row => <tr key={row.label}>
      <th scope="row">{row.label}{new Set(row.values).size > 1 && <small> · Changed</small>}</th>
      {row.values.map((value, index) => <td key={index}>
        {/^#[a-f0-9]{6}$/i.test(value) && <span className="item-swatch" style={{ backgroundColor: value }}/>}
        {value}
      </td>)}
    </tr>)}</tbody>
  </table></div>;
}

export default function CompanyHistory({ companyId, resource, record }: { companyId: string; resource: string; record: string }) {
  const [history, setHistory] = useState<HistoryEntry[]>();
  const [error, setError] = useState('');
  const [selection, setSelection] = useState('');
  const [busy, setBusy] = useState(false);

  async function load() {
    setBusy(true);
    setError('');
    try {
      const records = await accountApi<HistoryEntry[]>(`/companies/${companyId}/history/${resource}/${record}`);
      setHistory(records);
      setSelection(records[0]?.id ?? '');
    } catch (reason) { setError((reason as Error).message); }
    finally { setBusy(false); }
  }

  const event = history?.find(entry => entry.id === selection);
  const fields = new Set([...Object.keys(event?.previous ?? {}), ...Object.keys(event?.current ?? {})]);
  const formatted = (value: unknown) => value == null ? '—' : typeof value === 'object' ? JSON.stringify(value) : String(value);
  const rows = [...fields].filter(key => !['company_id', 'id'].includes(key) &&
    JSON.stringify(event?.previous?.[key]) !== JSON.stringify(event?.current?.[key]))
    .map(key => ({ label: key.replaceAll('_', ' '), values: [formatted(event?.previous?.[key]), formatted(event?.current?.[key])] }));

  return <details className="item-card" onToggle={event => {
    if (event.currentTarget.open && !history && !busy && !error) void load();
  }}>
    <summary>Change history</summary>
    {error && <p role="alert">{error} <button className="secondary-button" onClick={() => void load()}>Retry</button></p>}
    {busy && <p role="status">Loading history…</p>}
    {history?.length === 0 && <p>No recorded changes for this item yet.</p>}
    {history && history.length > 0 && <>
      <label>Change<select aria-label="Change" value={selection} onChange={event => setSelection(event.target.value)}>
        {history.map(entry => <option value={entry.id} key={entry.id}>
          {entry.action} · {new Date(entry.recorded_at).toLocaleString()} · {[entry.first_name, entry.last_name].filter(Boolean).join(' ') || 'System'}
        </option>)}
      </select></label>
      {event && <ComparisonTable columns={['Previous', 'Current']} rows={rows}/>}
    </>}
  </details>;
}
