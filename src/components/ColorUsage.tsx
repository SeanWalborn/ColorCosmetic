import { Link } from 'react-router-dom';
import { colorUsage } from '../data/items';
import { useWorkspace } from '../state/WorkspaceContext';
import StatusBadge from './StatusBadge';

export default function ColorUsage({ colorId, excludeItem }: { colorId: string; excludeItem?: string }) {
  const { items, projects } = useWorkspace();
  const uses = colorUsage(items, colorId).filter(({ item }) => item.id !== excludeItem);
  const distinctItems = new Set(uses.map(({ item }) => item.id)).size;

  return <section className="section-block">
    <div className="section-heading"><h3>Used In Other Items</h3><span>{distinctItems} {distinctItems === 1 ? 'item' : 'items'}</span></div>
    {uses.length ? <ul className="item-card-list">{uses.map(({ item, selection }) => <li key={selection.id} className="item-card">
      <Link className="text-link" to={`/projects/${item.projectId}/items/${item.id}?selection=${selection.id}`}>Item #{item.number} · {item.name}</Link>
      <span>{projects.find(project => project.id === item.projectId)?.name} · Color #{selection.number} · {selection.name}</span>
      <span>{selection.formula} · {selection.supplier}</span><StatusBadge status={selection.status}/>
    </li>)}</ul> : <p>No linked items to display.</p>}
  </section>;
}
