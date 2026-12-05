import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useWorkspace } from '../state/WorkspaceContext';
import { useUser } from '../state/UserContext';
import ItemFormDialog from './ItemFormDialog';
import StatusBadge from './StatusBadge';

export default function ProjectItems({ projectId }: { projectId: string }) {
  const { colors, items } = useWorkspace();
  const { can } = useUser();
  const [adding, setAdding] = useState(false);
  const projectItems = items.filter(item => item.projectId === projectId);

  return <section className="section-block">
    <div className="section-heading"><h3>Product items <span className="count-label">{projectItems.length}</span></h3>
      {can('manageProjects') && <button className="secondary-button" onClick={() => setAdding(true)}>Add Item</button>}
    </div>
    {projectItems.length ? <ul className="item-card-list">{projectItems.map(item => <li key={item.id}>
      <Link className="item-card" to={`/projects/${projectId}/items/${item.id}`}>
        <strong>Item #{item.number}</strong><span>{item.name}</span><StatusBadge status={item.status}/>
        <span className="item-swatches" aria-label="Selected colors">{item.selections.map(selection => {
          const color = colors.find(entry => entry.id === selection.colorId);
          return <span key={selection.id} className="item-swatch" style={{ backgroundColor: color?.hex }} title={selection.name} aria-label={selection.name}/>;
        })}</span>
      </Link>
    </li>)}</ul> : <p className="field-help">No product items yet.</p>}
    {adding && <ItemFormDialog projectId={projectId} onClose={() => setAdding(false)}/>}
  </section>;
}
