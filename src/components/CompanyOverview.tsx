import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { accountApi } from '../api/accounts';

const metrics = {
  projects: ['Projects', 'projects'], product_items: ['Product items', 'catalog&resource=items'],
  library_colors: ['Library colors', 'catalog&resource=colors'], factory_samples: ['Factory samples', 'catalog&resource=samples'],
  production_runs: ['Production runs', 'catalog&resource=runs'],
} as const;
interface Overview {
  counts: Record<keyof typeof metrics, number>;
  activity: { id: string; label: string; action: string; recorded_at: string; first_name: string | null; last_name: string | null }[];
}

export default function CompanyOverview({ companyId }: { companyId: string }) {
  const [overview, setOverview] = useState<Overview>();
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    accountApi<Overview>(`/companies/${companyId}/workspace`).then(data => {
      if (active) setOverview(data);
    }).catch(reason => { if (active) setError((reason as Error).message); });
    return () => { active = false; };
  }, [companyId]);

  if (error) return <p className="form-error" role="alert">{error}</p>;
  if (!overview) return <p role="status">Loading company dashboard…</p>;
  return <section className="section-block">
    <h2>Workspace overview</h2>
    <div className="sample-grid">{(Object.keys(metrics) as (keyof typeof metrics)[]).map(key =>
      <Link className="item-card" key={key} to={`?section=${metrics[key][1]}`}>
        <strong>{overview.counts[key]}</strong><span>{metrics[key][0]}</span>
      </Link>)}</div>
    <h3>Recent activity</h3>
    {overview.activity.length ? <ul className="item-card-list">{overview.activity.map(entry => <li key={entry.id} className="item-card">
      <strong>{entry.label}</strong><span>{entry.action.toLowerCase()} · {[entry.first_name, entry.last_name].filter(Boolean).join(' ') || 'System'}</span>
      <time dateTime={entry.recorded_at}>{new Date(entry.recorded_at).toLocaleString()}</time>
    </li>)}</ul> : <p>No catalog or project changes recorded yet.</p>}
  </section>;
}
