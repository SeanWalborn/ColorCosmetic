import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import AddColorDialog from '../components/AddColorDialog';
import FactorySamples from '../components/FactorySamples';
import ReferenceImageGallery from '../components/ReferenceImageGallery';
import ColorUsage from '../components/ColorUsage';
import ItemFormDialog from '../components/ItemFormDialog';
import PageHeading from '../components/PageHeading';
import SelectionDialog from '../components/SelectionDialog';
import StatusBadge from '../components/StatusBadge';
import type { DevelopmentColor } from '../data/dashboard';
import type { ColorSelection, ProductItem } from '../data/items';
import { useItemActions } from '../state/useItemActions';
import { useUser } from '../state/UserContext';
import { useWorkspace } from '../state/WorkspaceContext';

function ProductionHistory({ item }: { item: ProductItem }) {
  const { can } = useUser();
  const { addProductionRun } = useItemActions();
  const [error, setError] = useState('');
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    try {
      addProductionRun(item.id, { date: String(data.get('date')), reference: String(data.get('reference')), notes: String(data.get('notes')) });
      form.reset();
      setError('');
    } catch (reason) {
      setError((reason as Error).message);
    }
  }
  return <section className="section-block">
    <div className="section-heading"><h2>Production &amp; Reorder History</h2></div>
    {item.productionRuns.length ? <ul className="item-card-list">{[...item.productionRuns].sort((a, b) => b.date.localeCompare(a.date)).map(run => <li key={run.id} className="item-card">
      <strong>{run.reference}</strong><time dateTime={run.date}>{run.date}</time><span>{run.notes}</span>
    </li>)}</ul> : <p>No production runs recorded.</p>}
    {can('manageProjects') && <details className="item-card"><summary>Record Production Run</summary>
      <form className="item-fields" onSubmit={save}>
        <label>Production date<input type="date" name="date" required/></label>
        <label>Batch or order reference<input name="reference" maxLength={100} required/></label>
        <label>Notes<textarea name="notes" maxLength={1200}/></label>
        {error && <p role="alert" className="form-error">{error}</p>}
        <button className="secondary-button">Save Production Run</button>
      </form>
    </details>}
  </section>;
}

export default function ItemDetail() {
  const { projectId, itemId } = useParams();
  const navigate = useNavigate();
  const [search] = useSearchParams();
  const selected = search.get('selection');
  const [expanded, setExpanded] = useState<string | null>(selected);
  useEffect(() => { setExpanded(selected); }, [selected, itemId]);
  const { items, projects, colors, samples } = useWorkspace();
  const { can } = useUser();
  const { removeItem, unlinkSelection } = useItemActions();
  const [editItem, setEditItem] = useState(false);
  const [creatingColor, setCreatingColor] = useState(false);
  const [editor, setEditor] = useState<{ selection?: ColorSelection; newColor?: DevelopmentColor } | null>(null);
  const project = projects.find(entry => entry.id === projectId);
  const item = items.find(entry => entry.id === itemId && entry.projectId === projectId);

  if (!project || !item) return <><h1>Item not found</h1><Link className="text-link" to="/projects">All projects</Link></>;
  const projectPath = `/projects/${project.id}`;

  return <>
    <Link className="text-link back-link" to={projectPath}>{project.name}</Link>
    <PageHeading eyebrow={`${project.company} / ${item.category}`} title={`Item #${item.number} · ${item.name}`} description={item.description}>
      <div className="heading-actions"><StatusBadge status={item.status}/>
        {can('manageProjects') && <>
          <button className="secondary-button" onClick={() => setEditItem(true)}>Edit Item</button>
          <button className="secondary-button" onClick={() => {
            if (window.confirm(`Remove item #${item.number} and its selections and production history?`)) {
              removeItem(item.id);
              navigate(projectPath);
            }
          }}>Remove Item</button>
        </>}
      </div>
    </PageHeading>
    <section className="section-block">
      <div className="section-heading"><h2>Color Selections</h2>
        {can('editColors') && <div className="heading-actions">
          <button className="secondary-button" onClick={() => setCreatingColor(true)}>Create New Color</button>
          <button className="primary-button" onClick={() => setEditor({})}>Link Existing Color</button>
        </div>}
      </div>
      {!item.selections.length && <p>No color selections yet.</p>}
      {item.selections.map(selection => {
        const color = colors.find(entry => entry.id === selection.colorId);
        const approved = samples.filter(sample => sample.selectionId === selection.id)
          .flatMap(sample => sample.revisions.filter(revision => revision.status === 'Approved').map(revision => ({ sample, revision })));
        return <details key={selection.id} className="item-card item-selection" open={expanded === selection.id}>
          <summary onClick={event => { event.preventDefault(); setExpanded(expanded === selection.id ? null : selection.id); }}>
            <span className="item-swatch" style={{ backgroundColor: color?.hex }} aria-label={color?.hex ?? 'Swatch unavailable'}/>
            <strong>Color #{selection.number} · {selection.name}</strong>
            {selection.pantone && <span>Pantone {selection.pantone}</span>}
            <StatusBadge status={selection.status}/><span>{color ? `Linked · ${color.id}` : 'Library reference unavailable'}</span>
          </summary>
          <dl className="item-fields">
            <div><dt>Formula</dt><dd>{selection.formula}</dd></div>
            <div><dt>Formula version</dt><dd>{selection.formulaVersion || 'Unspecified'}</dd></div>
            <div><dt>Supplier</dt><dd>{selection.supplier}</dd></div>
            <div><dt>Factory</dt><dd>{selection.factory}</dd></div>
            <div><dt>Approval status</dt><dd>{selection.status}</dd></div>
          </dl>
          <h3>Special Ingredients</h3>
          {selection.ingredients?.length ? <ul>{selection.ingredients.map((ingredient, index) => <li key={index}>
            <strong>{ingredient.name}</strong> · {ingredient.description}
          </li>)}</ul> : <p>No ingredient callouts yet.</p>}
          {selection.ingredientNotes && <p>{selection.ingredientNotes}</p>}
          <div className="heading-actions">
            {color && <Link className="text-link" to={`/colors/${encodeURIComponent(color.id)}`}>View Library Color</Link>}
            {can('editColors') && <>
              <button className="secondary-button" onClick={() => setEditor({ selection })}>Edit Selection</button>
              <button className="secondary-button" onClick={() => {
                if (window.confirm(`Unlink Color #${selection.number} from this item?`)) unlinkSelection(item.id, selection.id);
              }}>Unlink Color</button>
            </>}
          </div>
          {approved.length > 0 && <section><h3>Approved Factory Samples</h3><ul>{approved.map(({ sample, revision }) => <li key={revision.id}>
            {sample.factory} · {sample.sampleNumber} · Revision {revision.number} · Formula {revision.formula}
          </li>)}</ul></section>}
          {color && expanded === selection.id && <>
            <FactorySamples color={color} selectionId={selection.id}/>
            <ReferenceImageGallery key={selection.id} color={color} selectionId={selection.id} showIllustrations={false}/>
          </>}
          <ColorUsage colorId={selection.colorId} excludeItem={item.id}/>
        </details>;
      })}
    </section>
    <ProductionHistory key={item.id} item={item}/>
    {editItem && <ItemFormDialog projectId={project.id} item={item} onClose={() => setEditItem(false)}/>}
    {creatingColor && <AddColorDialog company={project.company} libraryOnly onClose={() => setCreatingColor(false)}
      onCreated={(_name, _company, newColor) => { setCreatingColor(false); setEditor({ newColor }); }}/>}
    {editor && <SelectionDialog itemId={item.id} company={project.company} {...editor} onClose={() => setEditor(null)}/>}
  </>;
}
