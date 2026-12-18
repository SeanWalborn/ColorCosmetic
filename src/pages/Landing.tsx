import { useEffect, useState } from 'react';
import { accountApi, accountsConfigured, destination, type Profile } from '../api/accounts';
import { Link, Outlet, useParams } from 'react-router-dom';
import Account from './Account';
import { ArrowRight, Building2, FileText, GitCompareArrows, Layers3, Palette, Users } from 'lucide-react';

const features = [
  [Palette, 'Centralized Color Library', 'Keep a master reference for each shade and see which products use it.'],
  [Layers3, 'Product and Item Management', 'Organize projects by item number and keep each shade’s formula with its product.'],
  [Building2, 'Factory Sample Comparisons', 'Review appearance, photos, and physical samples from different manufacturers.'],
  [GitCompareArrows, 'Revision Tracking', 'Follow changes to a color reference or an individual factory sample.'],
  [Users, 'Team Collaboration', 'Keep product, lab, and approvals context together.'],
  [FileText, 'Reports and Exports', 'Build a printable project snapshot for supplier and factory discussions.'],
] as const;

function GuestLinks() {
  return <><Link to="/about/login">Log In</Link><Link to="/about/signup">Sign Up</Link></>;
}

function PublicAccountLinks() {
  const [dashboard, setDashboard] = useState<string | null | undefined>(accountsConfigured ? undefined : null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!accountsConfigured) return;
    let active = true;
    accountApi<Profile>('/me').then(profile => {
      if (active) setDashboard(destination(profile));
    }).catch(() => {
      // Public pages remain usable offline. Account screens handle connectivity errors.
      if (active) setDashboard(null);
    });
    return () => { active = false; };
  }, []);

  async function logout() {
    setBusy(true);
    setError('');
    try {
      await accountApi('/logout', { method: 'POST' });
      setDashboard(null);
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (dashboard === undefined) return <span role="status">Checking session…</span>;
  return dashboard ? <>
    <Link to={dashboard}>Dashboard</Link>
    <button className="secondary-button" disabled={busy} onClick={logout}>Log Out</button>
    {error && <span role="alert">{error}</span>}
  </> : <GuestLinks/>;
}

export default function Landing({ workspace = false }: { workspace?: boolean }) {
  const { section } = useParams();
  const home = !workspace && (!section || section === 'home');
  return <div className="landing">
    <header className="landing-header">
      <Link className="landing-brand" to="/">Color Cosmetics</Link>
      <nav aria-label="Public navigation">
        <Link to="/">Home</Link><Link to="/about/features">Features</Link><Link to="/about/how-it-works">How It Works</Link>
        {section === 'login' || section === 'signup' ? <GuestLinks/> : !workspace && <PublicAccountLinks/>}
        <Link className="primary-button" to="/demo">Try Demo</Link>
      </nav>
    </header>
    <main>
      {home && <section className="landing-hero">
        <div><p className="eyebrow">COSMETICS COLOR DEVELOPMENT</p><h1>Manage every shade from reference to approval.</h1>
          <p>Bring product items, formulas, factory samples, revisions, and approvals into one workspace.</p>
          <div className="heading-actions"><Link className="primary-button" to="/about/signup">Create Company Account</Link><Link className="secondary-button" to="/demo">Explore Demo <ArrowRight size={16}/></Link></div>
        </div>
        <div className="landing-swatches" aria-hidden="true"><span/><span/><span/></div>
      </section>}
      {(home || section === 'features') && <section className="section-block">
        <h2>Features</h2><div className="sample-grid">{features.map(([Icon, title, description]) =>
          <article className="item-card" key={title}><Icon size={24}/><h3>{title}</h3><p>{description}</p></article>)}</div>
      </section>}
      {(home || section === 'how-it-works') && <section className="section-block">
        <h2>How It Works</h2><ol className="item-card-list">
          <li className="item-card"><strong>Plan a collection</strong><span>Create a project, add product item numbers, and link each item to its intended shades.</span></li>
          <li className="item-card"><strong>Review factory samples</strong><span>Record formula versions, photographs, and appearance observations. Compare samples and track revisions independently.</span></li>
          <li className="item-card"><strong>Share an approved reference</strong><span>Prepare a project report with current color selections and factory information.</span></li>
        </ol>
      </section>}
      {(section === 'login' || section === 'signup') && <Account key={section} mode={section}/>}
      {workspace && <Outlet/>}
    </main>
    <footer><span>Color Cosmetics</span><Link to="/demo">Explore Demo</Link><Link to="/about/features">Features</Link></footer>
  </div>;
}
