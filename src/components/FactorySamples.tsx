import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { DevelopmentColor } from '../data/dashboard';
import { appearanceDescriptions, sampleStatuses, type FactorySample, type FactorySampleRevision, type SampleInput, type SampleRevisionInput } from '../data/samples';
import { useUser } from '../state/UserContext';
import { useWorkspace } from '../state/WorkspaceContext';
import { hexToRgb, normalizeHex } from '../utils/color';
import StatusBadge from './StatusBadge';
import SamplePhotos from './SamplePhotos';

function SampleEditor({ color, sample, selectionId, onClose }: {
  color: DevelopmentColor; sample?: FactorySample; selectionId?: string; onClose: () => void;
}) {
  const { items, projects, samples, setSamples } = useWorkspace();
  const { currentUser, can, requirePermission } = useUser();
  const dialog = useRef<HTMLDialogElement>(null);
  const previous = sample?.revisions.at(-1);
  const [metadata, setMetadata] = useState<SampleInput>(sample ?? {
    selectionId: selectionId ?? '', factory: '', supplier: color.supplier, productType: color.productType, sampleNumber: '',
  });
  const [draft, setDraft] = useState<SampleRevisionInput>({
    date: new Date().toISOString().slice(0, 10), formula: previous?.formula ?? color.formula,
    hex: previous?.hex ?? '', appearance: previous?.appearance ?? 'Matches reference', notes: '',
    ingredients: previous?.ingredients ?? '', status: 'Submitted',
  });
  const [error, setError] = useState('');
  useEffect(() => { dialog.current?.showModal(); }, []);
  const selections = items.filter(item => projects.some(project => project.id === item.projectId && project.company === color.company))
    .flatMap(item => item.selections.filter(selection => selection.colorId === color.id).map(selection => ({ item, selection })));

  function save(event: FormEvent) {
    event.preventDefault();
    try {
      requirePermission('addRevisions');
      if (draft.status === 'Approved') requirePermission('approveColors');
      const hex = draft.hex.trim() ? normalizeHex(draft.hex) : '';
      if (hex === null) throw new Error('Enter a valid HEX approximation or leave it blank.');
      const details = {
        selectionId: metadata.selectionId, factory: metadata.factory.trim(), supplier: metadata.supplier.trim(),
        productType: metadata.productType.trim(), sampleNumber: metadata.sampleNumber.trim(),
      };
      if ([details.factory, details.supplier, details.productType, details.sampleNumber, draft.formula.trim(), draft.date].some(value => !value)) {
        throw new Error('Complete the sample details, date, and formula.');
      }
      if (!sample && samples.some(entry => entry.colorId === color.id &&
          entry.sampleNumber.toLowerCase() === details.sampleNumber.toLowerCase() && entry.factory.toLowerCase() === details.factory.toLowerCase())) {
        throw new Error('This factory already uses that sample number for this color. Add a revision to the existing sample.');
      }
      if (!sample && details.selectionId && !selections.some(({ selection }) => selection.id === details.selectionId)) {
        throw new Error('Choose a currently linked item selection.');
      }
      const id = crypto.randomUUID();
      const revisionId = crypto.randomUUID();
      const revision = {
        ...draft, id: revisionId, hex, formula: draft.formula.trim(), notes: draft.notes.trim(),
        ingredients: draft.ingredients.trim(), author: currentUser.name,
        approvedBy: draft.status === 'Approved' ? currentUser.name : undefined,
      };
      setSamples(existing => sample ? existing.map(entry => entry.id === sample.id
        ? { ...entry, revisions: [...entry.revisions, { ...revision, number: (entry.revisions.at(-1)?.number ?? 0) + 1 }] }
        : entry) : [...existing, { ...details, id, colorId: color.id, revisions: [{ ...revision, number: 1 }] }]);
      onClose();
    } catch (reason) {
      setError((reason as Error).message);
    }
  }
  return <dialog ref={dialog} className="create-dialog project-form-dialog" aria-labelledby="sample-editor-title" onCancel={onClose}>
    <h2 id="sample-editor-title">{sample ? `New Revision · ${sample.factory}` : 'Add Factory Sample'}</h2>
    <form onSubmit={save}>
      {!sample && <>
        {([['factory', 'Factory name'], ['supplier', 'Supplier'], ['productType', 'Product type'], ['sampleNumber', 'Sample number']] as const).map(([key, label]) =>
          <label key={key}>{label}<input required maxLength={100} value={metadata[key]} onChange={event => setMetadata({ ...metadata, [key]: event.target.value })}/></label>)}
        <label>Associated item color selection<select aria-label="Associated item color selection" value={metadata.selectionId} onChange={event => setMetadata({ ...metadata, selectionId: event.target.value })}>
          <option value="">Library reference only</option>
          {selections.map(({ item, selection }) => <option key={selection.id} value={selection.id}>Item #{item.number} · Color #{selection.number} · {selection.name}</option>)}
        </select></label>
      </>}
      <label>Sample date<input required type="date" value={draft.date} onChange={event => setDraft({ ...draft, date: event.target.value })}/></label>
      <label>Formula identifier<input required maxLength={100} value={draft.formula} onChange={event => setDraft({ ...draft, formula: event.target.value })}/></label>
      <label>Optional HEX approximation<input value={draft.hex} onChange={event => setDraft({ ...draft, hex: event.target.value })}/></label>
      <label>Appearance<select aria-label="Appearance" value={draft.appearance} onChange={event => setDraft({ ...draft, appearance: event.target.value as SampleRevisionInput['appearance'] })}>
        {appearanceDescriptions.map(description => <option key={description}>{description}</option>)}
      </select></label>
      <label>Appearance notes<textarea maxLength={1200} value={draft.notes} onChange={event => setDraft({ ...draft, notes: event.target.value })}/></label>
      <label>Special ingredients<textarea maxLength={1200} value={draft.ingredients} onChange={event => setDraft({ ...draft, ingredients: event.target.value })}/></label>
      <label>Sample status<select value={draft.status} onChange={event => setDraft({ ...draft, status: event.target.value as SampleRevisionInput['status'] })}>
        {sampleStatuses.filter(status => status !== 'Approved' || can('approveColors')).map(status => <option key={status}>{status}</option>)}
      </select></label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="dialog-actions"><button className="secondary-button" type="button" onClick={onClose}>Cancel</button><button className="primary-button">Save Sample Revision</button></div>
    </form>
  </dialog>;
}

function SampleSpecifications({ revision }: { revision: FactorySampleRevision }) {
  return <>
    {revision.hex && <p><span className="item-swatch" style={{ backgroundColor: revision.hex }}/> Approximation {revision.hex} · RGB {hexToRgb(revision.hex).join(', ')}</p>}
    <p>Revision {revision.number} · {revision.date} · {revision.formula} · {revision.author}</p>
    <p>{revision.appearance}{revision.notes && ` · ${revision.notes}`}</p>
    {revision.ingredients && <p>Special ingredients · {revision.ingredients}</p>}
    {revision.approvedBy && <p>Approved by {revision.approvedBy}</p>}
    <StatusBadge status={revision.status}/>
    <SamplePhotos revisionId={revision.id}/>
  </>;
}

export default function FactorySamples({ color, selectionId }: { color: DevelopmentColor; selectionId?: string }) {
  const { samples, setSamples } = useWorkspace();
  const { can, requirePermission, currentUser } = useUser();
  const [editing, setEditing] = useState<{ sample?: FactorySample } | null>(null);
  const [compare, setCompare] = useState<string[]>([]);
  const list = samples.filter(sample => sample.colorId === color.id && (!selectionId || sample.selectionId === selectionId));
  const compared = list.filter(sample => compare.includes(sample.id));

  function approve(sample: FactorySample) {
    requirePermission('approveColors');
    const latest = sample.revisions.at(-1);
    setSamples(entries => entries.map(entry => entry.id === sample.id ? {
      ...entry,
      revisions: entry.revisions.map(revision => revision.id === latest?.id
        ? { ...revision, status: 'Approved', approvedBy: currentUser.name } : revision),
    } : entry));
  }

  return <section className="section-block">
    <div className="section-heading"><div><h3>Factory Sample Comparison</h3>
      <p>Reference {color.pantone ? `Pantone ${color.pantone}` : color.id} · Photographs and digital approximations are visual references.</p>
    </div>{can('addRevisions') && <button className="secondary-button" onClick={() => setEditing({})}>Add Factory Sample</button>}</div>
    {!list.length && <p>No factory samples recorded.</p>}
    <div className="sample-grid">{list.map(sample => {
      const latest = sample.revisions.at(-1)!;
      return <article key={sample.id} className="item-card">
        <h4>{sample.factory} · {sample.sampleNumber}</h4><p>{sample.supplier} · {sample.productType}</p>
        <SampleSpecifications revision={latest}/>
        <label><input type="checkbox" checked={compare.includes(sample.id)} onChange={event => setCompare(event.target.checked
          ? [...compare, sample.id] : compare.filter(id => id !== sample.id))}/> Compare {sample.factory}</label>
        <div className="heading-actions">
          {can('addRevisions') && <button className="secondary-button" onClick={() => setEditing({ sample })}>New Revision</button>}
          {can('approveColors') && latest.status !== 'Approved' && <button className="primary-button" onClick={() => approve(sample)}>Approve Sample</button>}
        </div>
        {sample.revisions.length > 1 && <details><summary>Revision History</summary>
          {sample.revisions.slice(0, -1).map(revision => <div className="item-card" key={revision.id}><SampleSpecifications revision={revision}/></div>)}
        </details>}
      </article>;
    })}</div>
    {compared.length > 1 && <section className="section-block"><h4>Selected Samples</h4><div className="sample-grid">{compared.map(sample =>
      <article className="item-card" key={sample.id}><strong>{sample.factory} · {sample.sampleNumber}</strong><SampleSpecifications revision={sample.revisions.at(-1)!}/></article>)}</div></section>}
    {editing && <SampleEditor color={color} selectionId={selectionId} {...editing} onClose={() => setEditing(null)}/>}
  </section>;
}
