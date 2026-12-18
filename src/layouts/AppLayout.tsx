import { useState } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import { LayoutDashboard, Layers3, Palette, ChartNoAxesCombined, UserRound, ArrowLeft, ChevronRight } from 'lucide-react';
import { resetDemo } from '../storage/demo';
import { useUser } from '../state/UserContext';
import { useWorkspace } from '../state/WorkspaceContext';
import WorkspaceFrame from './WorkspaceFrame';

const navigation = [{ path: '/demo', label: 'Dashboard', icon: LayoutDashboard }, { path: '/projects', label: 'Projects', icon: Layers3 },
  { path: '/colors', label: 'Color Library', icon: Palette }, { path: '/reports', label: 'Reports', icon: ChartNoAxesCombined }, { path: '/profile', label: 'Profile', icon: UserRound }];

export default function AppLayout() {
  const { currentUser, users, switchUser } = useUser();
  const { projects, persistenceError } = useWorkspace();
  const { pathname } = useLocation();
  const [resetting, setResetting] = useState(false);
  const [resetError, setResetError] = useState('');
  async function reset() {
    if (!window.confirm('Reset this browser’s demo projects, colors, notes, users, and uploaded photos?')) return;
    setResetting(true);
    setResetError('');
    try {
      await resetDemo();
      window.location.hash = '/demo';
      window.location.reload();
    } catch (error) {
      setResetError((error as Error).message);
      setResetting(false);
    }
  }
  const projectDetail = pathname.startsWith('/projects/');
  const colorDetail = pathname.startsWith('/colors/');
  const title = /^\/projects\/[^/]+\/items\//.test(pathname) ? 'Item details' : colorDetail ? 'Color details'
    : projectDetail ? 'Project details' : navigation.find(item => item.path === pathname)?.label ?? 'Page not found';
  return <WorkspaceFrame home="/demo" title={title} footer="Prototype · Saved on this browser"
    links={navigation.map(item => ({ ...item, active: pathname === item.path || pathname.startsWith(item.path + '/'),
      count: item.path === '/projects' ? projects.length : undefined }))}
    profile={{ path: '/profile', name: currentUser.name, role: currentUser.role }}
    breadcrumbs={projectDetail ? <><Link to="/projects">Projects</Link><ChevronRight size={14}/></>
      : colorDetail ? <><Link to="/colors">Library</Link><ChevronRight size={14}/></> : undefined}
    topbar={<label className="demo-user-switch">Demo user<select aria-label="Simulated logged-in user" value={currentUser.id}
      onChange={event => switchUser(event.target.value)}>{users.map(user =>
        <option key={user.id} value={user.id}>{user.name} · {user.role}</option>)}</select></label>}>
    <header className="demo-toolbar">
      <strong>Demo Mode</strong>
      <Link className="secondary-button" to="/"><ArrowLeft size={16} aria-hidden="true"/>Back to Home</Link>
      <Link className="secondary-button" to="/about/signup">Create Company Account</Link>
      <button className="secondary-button" disabled={resetting} onClick={() => void reset()}>Reset Demo</button>
    </header>
    {resetError && <p className="form-error" role="alert">{resetError}</p>}
    {persistenceError && <p className="form-error" role="alert">{persistenceError}</p>}
    <div key={`${currentUser.id}-${currentUser.role}`}><Outlet/></div>
  </WorkspaceFrame>;
}
