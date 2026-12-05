import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import CompanyHistory from './CompanyHistory';
import { accountApi, type CompanyRole } from '../api/accounts';
import StatusBadge from './StatusBadge';

const statuses = ['development', 'review', 'approved', 'production'] as const;
interface Project {
  id: string;
  name: string;
  category: string;
  description: string;
  status: typeof statuses[number];
}

export default function CompanyProjects({ companyId, role }: { companyId: string; role: CompanyRole }) {
  const [projects, setProjects] = useState<Project[]>();
  const [editing, setEditing] = useState<Project | 'new'>();
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const base = `/companies/${companyId}/projects`;
  useEffect(() => {
    let active = true;
    accountApi<Project[]>(base).then(records => { if (active) setProjects(records); })
      .catch(reason => { if (active) setError((reason as Error).message); });
    return () => { active = false; };
  }, [base]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(event.currentTarget));
    const id = typeof editing === 'object' ? editing.id : undefined;
    setBusy(true);
    setError('');
    try {
      const saved = await accountApi<Project>(id ? `${base}/${id}` : base, { method: id ? 'PATCH' : 'POST', body });
      setProjects(current => [saved, ...(current ?? []).filter(project => project.id !== saved.id)]);
      setEditing(undefined);
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove(project: Project) {
    if (!window.confirm(`Remove project ${project.name}?`)) return;
    setBusy(true); setError('');
    try {
      await accountApi(`/companies/${companyId}/workspace/projects/${project.id}`, { method: 'DELETE' });
      setProjects(current => current?.filter(entry => entry.id !== project.id));
    } catch (reason) { setError((reason as Error).message); }
    finally { setBusy(false); }
  }

  const results = projects?.filter(project => (!status || project.status === status) &&
    `${project.name} ${project.category}`.toLowerCase().includes(query.trim().toLowerCase()));
  const draft = editing === 'new' ? undefined : editing;
  return <section className="section-block">
    <div className="section-heading"><h2>Company Projects</h2>
      {role !== 'viewer' && <button className="primary-button" disabled={busy} onClick={() => setEditing('new')}>Create Project</button>}
    </div>
    {error && <p className="form-error" role="alert">{error}</p>}
    {editing && <form className="item-card item-fields" key={draft?.id ?? 'new'} onSubmit={save}>
      <label>Project name<input name="name" required maxLength={100} defaultValue={draft?.name}/></label>
      <label>Category<input name="category" required maxLength={100} defaultValue={draft?.category}/></label>
      <label>Description<textarea name="description" required maxLength={1200} defaultValue={draft?.description}/></label>
      <label>Status<select name="status" defaultValue={draft?.status ?? 'development'}>{statuses.filter(status => status !== 'approved' || role === 'administrator' || role === 'manager').map(status => <option key={status}>{status}</option>)}</select></label>
      <div className="heading-actions"><button className="primary-button" disabled={busy}>Save Project</button>
        <button type="button" className="secondary-button" disabled={busy} onClick={() => setEditing(undefined)}>Cancel</button></div>
    </form>}
    <div className="heading-actions workspace-filters">
      <label>Search projects<input type="search" value={query} onChange={event => setQuery(event.target.value)}/></label>
      <label>Project status<select value={status} onChange={event => setStatus(event.target.value)}>
        <option value="">All statuses</option>{statuses.map(option => <option key={option}>{option}</option>)}
      </select></label>
    </div>
    {results?.length ? <ul className="item-card-list">{results.map(project => <li className="item-card" key={project.id}>
      <h3>{project.name}</h3><p>{project.category} · {project.description}</p>
      <StatusBadge status={project.status}/>
      <Link to={`?section=catalog&resource=items&project=${project.id}`}>View project items</Link>
      <CompanyHistory companyId={companyId} resource="projects" record={project.id}/>
      {(role === 'administrator' || role === 'manager') && <button className="secondary-button" disabled={busy}
        onClick={() => void remove(project)}>Remove Project</button>}
      {role !== 'viewer' && (project.status !== 'approved' || role !== 'developer') && <button className="secondary-button" disabled={busy} onClick={() => setEditing(project)}>Edit Project</button>}
    </li>)}</ul> : projects && <p>{projects.length ? 'No matching projects.' : 'No company projects yet.'}</p>}
  </section>;
}
