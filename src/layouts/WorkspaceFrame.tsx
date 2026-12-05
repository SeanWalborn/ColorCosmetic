import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ChevronRight, Menu, Sparkles, X, type LucideIcon } from 'lucide-react';
import { initials } from '../state/UserContext';

export interface WorkspaceLink {
  path: string;
  label: string;
  icon: LucideIcon;
  active: boolean;
  count?: number;
}

export default function WorkspaceFrame({ home, title, links, profile, topbar, breadcrumbs, footer, navigationLabel = 'Main navigation', children }: {
  home: string; title: string; links: WorkspaceLink[];
  profile: { path: string; name: string; role: string };
  topbar?: ReactNode; breadcrumbs?: ReactNode; footer: string; navigationLabel?: string; children: ReactNode;
}) {
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const sidebar = useRef<HTMLElement>(null);
  const menu = useRef<HTMLButtonElement>(null);
  useEffect(() => { window.scrollTo(0, 0); setOpen(false); }, [location.pathname, location.search]);
  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    sidebar.current?.querySelector<HTMLElement>('.mobile-close')?.focus();
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false);
      if (event.key !== 'Tab') return;
      const nodes = Array.from(sidebar.current?.querySelectorAll<HTMLElement>('a[href],button:not([disabled])') ?? [])
        .filter(node => node.getClientRects().length);
      const first = nodes[0], last = nodes.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    }
    const media = window.matchMedia('(min-width: 651px)');
    const resize = () => { if (media.matches) setOpen(false); };
    media.addEventListener('change', resize);
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = previous;
      document.removeEventListener('keydown', onKey);
      media.removeEventListener('change', resize);
      if (!media.matches) menu.current?.focus();
    };
  }, [open]);

  return <div className="app-shell">
    <a href="#main-content" className="skip-link" onClick={event => {
      event.preventDefault();
      const main = document.getElementById('main-content');
      main?.focus();
      main?.scrollIntoView();
    }}>Skip to content</a>
    {open && <button className="nav-backdrop" aria-label="Close navigation" onClick={() => setOpen(false)}/>}
    <aside ref={sidebar} aria-label="Workspace navigation" className={`sidebar ${open ? 'is-open' : ''}`}>
      <Link to={home} className="brand" onClick={() => setOpen(false)}>
        <span className="brand-mark"><span/><span/><span/><span/></span><span>color<span className="brand-subtitle">COSMETICS</span></span>
      </Link>
      <button className="mobile-close icon-button" aria-label="Close navigation" onClick={() => setOpen(false)}><X size={20}/></button>
      <div className="workspace-label">WORKSPACE</div>
      <nav aria-label={navigationLabel}>{links.map(({ path, label, icon: Icon, active, count }) =>
        <Link key={path} to={path} onClick={() => setOpen(false)} className={`nav-item ${active ? 'active' : ''}`} aria-current={active ? 'page' : undefined}>
          <Icon size={19}/><span>{label}</span>{count !== undefined && <span className="nav-count" aria-hidden="true">{count}</span>}
        </Link>)}</nav>
      <div className="sidebar-bottom">
        <div className="workspace-note"><Sparkles size={18}/><h3>A shared language for color.</h3><p>From first concept to final formula. Keep every shade connected.</p><span className="small-label">YOUR COLOR WORKSPACE</span></div>
        <Link to={profile.path} className="user-link"><span className="avatar">{initials(profile.name)}</span>
          <span><strong>{profile.name}</strong><small>{profile.role}</small></span><ChevronRight size={16}/>
        </Link>
      </div>
    </aside>
    <div className="main-area" inert={open}>
      <header className="topbar">
        <div className="breadcrumb">
          <button ref={menu} className="mobile-menu icon-button" aria-label="Open navigation" aria-expanded={open} onClick={() => setOpen(true)}><Menu size={21}/></button>
          <Link className="workspace-crumb" to={home}>Workspace</Link><ChevronRight className="crumb-divider" size={14}/>
          {breadcrumbs}<strong>{title}</strong>
        </div>
        <div className="topbar-right">{topbar}<Link to={profile.path} className="top-avatar avatar" aria-label="Your profile">{initials(profile.name)}</Link></div>
      </header>
      <main id="main-content" tabIndex={-1}>{children}</main>
      <footer><span>Color Cosmetics <span className="dot-separator">·</span> Consistency in every shade.</span><span>{footer}</span></footer>
    </div>
  </div>;
}
