import { useEffect, useState, type FormEvent } from 'react';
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
      <label>Status<select name="status" defaultValue={draft?.status ?? 'development'}>{statuses.map(status => <option key={status}>{status}</option>)}</select></label>
      <div className="heading-actions"><button className="primary-button" disabled={busy}>Save Project</button>
        <button type="button" className="secondary-button" disabled={busy} onClick={() => setEditing(undefined)}>Cancel</button></div>
    </form>}
    {projects?.length ? <ul className="item-card-list">{projects.map(project => <li className="item-card" key={project.id}>
      <h3>{project.name}</h3><p>{project.category} · {project.description}</p>
      <StatusBadge status={project.status}/>
      {role !== 'viewer' && <button className="secondary-button" disabled={busy} onClick={() => setEditing(project)}>Edit Project</button>}
    </li>)}</ul> : projects && <p>No company projects yet.</p>}
  </section>;
}
