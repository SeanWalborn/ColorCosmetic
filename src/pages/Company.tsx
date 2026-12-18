import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { History, LayoutDashboard, Layers3, Palette, FlaskConical, GitCompareArrows, FileText, Users, Image, Boxes, Factory, Link2, FolderOpen, Upload } from 'lucide-react';
import WorkspaceFrame from '../layouts/WorkspaceFrame';
import CompanyOverview from '../components/CompanyOverview';
import CompanyReports from '../components/CompanyReports';
import CompanyImports from '../components/CompanyImports';
import CompanyCatalog from '../components/CompanyCatalog';
import CompanyProjects from '../components/CompanyProjects';
import { accountApi, ApiError, companyRoles, type CompanyRole, type Profile } from '../api/accounts';

interface CompanyData {
  role: CompanyRole;
  details: { id: string; name: string; email: string; contact: string; description: string };
  team: { id: string; first_name: string; last_name: string; job_title: string; email?: string; role: CompanyRole }[];
  pending: { id: string; email: string; role: CompanyRole; expires_at: string }[];
}

export default function Company({ profileOnly = false }: { profileOnly?: boolean }) {
  const { companyId } = useParams();
  const navigate = useNavigate();
  const [search] = useSearchParams();
  const section = search.get('section') ?? 'dashboard';
  const page = Number(search.get('page'));
  const activityPage = Number.isInteger(page) && page > 0 && page <= 1000000 ? page : 1;
  const catalogResource = search.get('resource') ?? undefined;
  const catalogRecord = search.get('record') ?? undefined;
  const reuseItem = search.get('reuseItem');
  const reuseColor = search.get('reuseColor');
  const catalogKey = `${companyId}:${catalogResource}:${catalogRecord}:${reuseItem}:${reuseColor}`;
  const [profile, setProfile] = useState<Profile>();
  const [company, setCompany] = useState<CompanyData>();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const path = `/companies/${companyId}`;

  useEffect(() => {
    let active = true;
    setCompany(undefined);
    setError('');
    const load = async () => {
      try {
        const account = await accountApi<Profile>('/me');
        const workspace = companyId ? await accountApi<CompanyData>(path) : undefined;
        if (active) { setProfile(account); setCompany(workspace); }
      } catch (reason) {
        if (!active) return;
        if (reason instanceof ApiError && reason.status === 401) navigate('/about/login', { replace: true });
        else setError((reason as Error).message);
      }
    };
    void load();
    return () => { active = false; };
  }, [companyId, path, navigate]);

  async function update(work: () => Promise<void>, message: string) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await work();
      setNotice(message);
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>, endpoint: string, method: 'POST' | 'PATCH', message: string) {
    event.preventDefault();
    const form = event.currentTarget;
    const body = Object.fromEntries(new FormData(form));
    void update(async () => {
      await accountApi(endpoint, { method, body });
      if (endpoint === '/me') setProfile(await accountApi<Profile>('/me'));
      else setCompany(await accountApi<CompanyData>(path));
      if (method === 'POST') form.reset();
    }, message);
  }

  const [importsOpen, setImportsOpen] = useState(false);
  const [catalogOpen, setCatalogOpen] = useState(false);
  const admin = company?.role === 'administrator';
  const workspace = <section className="section-block company-page">
    <div className="section-heading">
      <h1>{profileOnly ? 'Your Account' : company?.details.name ?? 'Company Workspace'}</h1>
      {profile && <button className="secondary-button" disabled={busy} onClick={() => void update(async () => {
        await accountApi('/logout', { method: 'POST' });
        navigate('/about/login', { replace: true });
      }, 'Signed out.')}>Log Out</button>}
    </div>
    {error && <p role="alert" className="form-error">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {!profile && !error && <p>Loading account…</p>}
    {profile && <div className="heading-actions"><Link className="text-link" to="/account/profile">Your Profile</Link>
      {profile.memberships.map(member => <Link className="text-link" key={member.id} to={`/company/${member.id}`}>{member.name} · {member.role}</Link>)}</div>}
    {profile && profileOnly && <form className="item-card account-panel item-fields" onSubmit={event => submit(event, '/me', 'PATCH', 'Profile saved.')}>
      <h2>Profile</h2><p>{profile.user.email}</p>
      <label>First name<input name="firstName" defaultValue={profile.user.first_name} maxLength={100} required/></label>
      <label>Last name<input name="lastName" defaultValue={profile.user.last_name} maxLength={100} required/></label>
      <label>Job title<input name="jobTitle" defaultValue={profile.user.job_title} maxLength={100}/></label>
      <button className="primary-button" disabled={busy}>Save Profile</button>
    </form>}
    {company && company.details.id === companyId && <>
      {section === 'activity' && <CompanyOverview key={`${companyId}:${activityPage}`} companyId={company.details.id} activityPage={activityPage}/>}
      {section === 'dashboard' && <CompanyOverview key={`overview:${company.details.id}`} companyId={company.details.id}/>}
      {section === 'dashboard' && <details className="section-block" onToggle={event => setCatalogOpen(event.currentTarget.open)}>
        <summary>Product and color workspace</summary>
        {catalogOpen && <CompanyCatalog key={company.details.id} companyId={company.details.id} role={company.role}/>}
      </details>}
      {section === 'catalog' && <CompanyCatalog key={catalogKey} companyId={company.details.id} role={company.role}
        initialResource={catalogResource} focus={catalogRecord} project={search.get('project') ?? undefined}
        reuse={catalogResource === 'selections' && reuseItem && reuseColor ? { item: reuseItem, color: reuseColor } : undefined}/>}
      {admin && section === 'dashboard' && <details className="section-block" onToggle={event => setImportsOpen(event.currentTarget.open)}>
        <summary>PowerPoint import</summary>
        {importsOpen && <CompanyImports key={company.details.id} companyId={company.details.id}/>}
      </details>}
      {admin && section === 'imports' && <CompanyImports key={company.details.id} companyId={company.details.id}/>}
      {(section === 'dashboard' || section === 'projects') && <CompanyProjects key={`projects:${company.details.id}`} companyId={company.details.id} role={company.role}/>}
      {section === 'reports' && <CompanyReports key={company.details.id} companyId={company.details.id} role={company.role}/>}
      {section === 'team' && <>
      <section className="section-block item-card">
        <h2>Company Profile</h2>
        {admin ? <form key={company.details.id} className="item-fields" onSubmit={event => submit(event, path, 'PATCH', 'Company profile saved.')}>
          <label>Company name<input name="name" defaultValue={company.details.name} maxLength={100} required/></label>
          <label>Company email<input name="email" type="email" defaultValue={company.details.email} maxLength={254} required/></label>
          <label>Contact information<input name="contact" defaultValue={company.details.contact} maxLength={250}/></label>
          <label>Description<textarea name="description" defaultValue={company.details.description} maxLength={2000}/></label>
          <button className="primary-button" disabled={busy}>Save Company Profile</button>
        </form> : <><p>{company.details.description}</p><p>{company.details.contact || company.details.email}</p></>}
      </section>
      <section className="section-block item-card">
        <h2>Team Management</h2>
        {admin && <>
          <h3>Invite an Employee</h3>
          <form className="item-fields account-panel" onSubmit={event => submit(event, `${path}/invitations`, 'POST', 'Invitation sent.')}>
            <label>Email<input name="email" type="email" required maxLength={254}/></label>
            <label>Role<select name="role" defaultValue="viewer">{companyRoles.map(role => <option key={role}>{role}</option>)}</select></label>
            <button className="primary-button" disabled={busy}>Send Invitation</button>
          </form>
        </>}
        <ul className="item-card-list">{company.team.map(member => <li key={member.id} className="item-card">
          <strong>{member.first_name} {member.last_name}</strong>
          <span>{[member.job_title, member.email, member.role].filter(Boolean).join(' · ')}</span>
          {admin && <div className="heading-actions">
            <label>Company role<select value={member.role} disabled={busy} onChange={event => {
              const role = event.target.value;
              void update(async () => {
                await accountApi(`${path}/members/${member.id}`, { method: 'PATCH', body: { role } });
                setCompany(await accountApi<CompanyData>(path));
              }, 'Role updated.');
            }}>{companyRoles.map(role => <option key={role}>{role}</option>)}</select></label>
            <button className="secondary-button" disabled={busy} onClick={() => {
              if (!window.confirm(`Remove ${member.first_name} ${member.last_name} from this company?`)) return;
              void update(async () => {
                await accountApi(`${path}/members/${member.id}`, { method: 'PATCH', body: { remove: true } });
                setCompany(await accountApi<CompanyData>(path));
              }, 'Member removed.');
            }}>Remove Member</button>
          </div>}
        </li>)}</ul>
        {admin && <>
          <h3>Pending Invitations</h3>
          {company.pending.length ? <ul>{company.pending.map(invite => <li key={invite.id}>{invite.email} · {invite.role}</li>)}</ul>
          : <p>No pending invitations.</p>}
        </>}
      </section>
      </>}
    </>}
  </section>;

  if (!company || !profile) return workspace;
  const home = `/company/${company.details.id}`;
  const selected = section === 'catalog' && catalogResource ? `catalog&resource=${catalogResource}` : section;
  const navigation = [
    { key: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { key: 'projects', label: 'Projects', icon: Layers3 },
    { key: 'catalog&resource=items', label: 'Product items', icon: Boxes },
    { key: 'catalog&resource=colors', label: 'Color Library', icon: Palette },
    { key: 'catalog&resource=samples', label: 'Factory samples', icon: Factory },
    { key: 'catalog&resource=formulas', label: 'Formulations', icon: FlaskConical },
    { key: 'catalog&resource=revisions', label: 'Revisions', icon: GitCompareArrows },
    { key: 'catalog&resource=runs', label: 'Production runs', icon: Boxes },
    { key: 'catalog&resource=images', label: 'Photos', icon: Image },
    { key: 'catalog&resource=references', label: 'Product references', icon: Link2 },
    { key: 'catalog&resource=documents', label: 'Documents', icon: FolderOpen },
    { key: 'reports', label: 'Reports', icon: FileText },
    { key: 'activity', label: 'Activity History', icon: History },
    { key: 'team', label: 'Team', icon: Users },
    ...(admin ? [{ key: 'imports', label: 'PowerPoint imports', icon: Upload }] : []),
  ];
  return <WorkspaceFrame navigationLabel="Company workspace navigation" home={home} title={navigation.find(entry => entry.key === selected)?.label ?? 'Product development'}
    footer={company.details.name} profile={{ path: '/account/profile', name: `${profile.user.first_name} ${profile.user.last_name}`, role: company.role }}
    links={navigation.map(({ key, label, icon }) => ({ path: key === 'dashboard' ? home : `${home}?section=${key}`,
      label, icon, active: selected === key }))}>{workspace}</WorkspaceFrame>;
}
