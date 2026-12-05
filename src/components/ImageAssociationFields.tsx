import { useState } from 'react';
import type { ImageAssociation } from '../storage/referenceImages';
import { useWorkspace } from '../state/WorkspaceContext';
import LibraryColorPicker from './LibraryColorPicker';

export const emptyAssociation: ImageAssociation = {
  linkedColorId: '', selectionId: '', sampleRevisionId: '', manufacturer: '', sampleNotes: '',
};

export default function ImageAssociationFields({ company, value, onChange }: {
  company: string; value: ImageAssociation; onChange: (value: ImageAssociation) => void;
}) {
  const [picking, setPicking] = useState(false);
  const { items, samples, colors, projects } = useWorkspace();
  const color = colors.find(entry => entry.id === value.linkedColorId && entry.company === company);
  const selections = items.filter(item => projects.some(project => project.id === item.projectId && project.company === company))
    .flatMap(item => item.selections.filter(selection => selection.colorId === color?.id).map(selection => ({ item, selection })));
  const revisions = samples.filter(sample => sample.colorId === color?.id &&
      (!value.selectionId || !sample.selectionId || sample.selectionId === value.selectionId))
    .flatMap(sample => sample.revisions.map(revision => ({ sample, revision })));
  return <fieldset className="item-fields">
    <legend>Image Associations</legend>
    {color && <p className="library-link-summary"><span className="item-swatch" style={{ backgroundColor: color.hex }}/>
      <strong>{color.name} · {color.id}</strong></p>}
    <div className="heading-actions">
      <button type="button" className="secondary-button" onClick={() => setPicking(!picking)}>{picking ? 'Close Color Search' : 'Link to Existing Color'}</button>
      {value.linkedColorId && <button type="button" className="secondary-button" onClick={() =>
        onChange({ ...value, linkedColorId: '', selectionId: '', sampleRevisionId: '' })}>Remove Color Association</button>}
    </div>
    {picking && <LibraryColorPicker company={company} value={value.linkedColorId} onChange={entry =>
      onChange({ ...value, linkedColorId: entry.id, selectionId: '', sampleRevisionId: '' })}/>}
    {color && <>
      <label>Associated item color selection<select aria-label="Associated item color selection" value={value.selectionId} onChange={event =>
        onChange({ ...value, selectionId: event.target.value, sampleRevisionId: '' })}>
        <option value="">No item selection</option>
        {selections.map(({ item, selection }) => <option key={selection.id} value={selection.id}>Item #{item.number} · Color #{selection.number} · {selection.name}</option>)}
      </select></label>
      <label>Factory sample revision<select aria-label="Factory sample revision" value={value.sampleRevisionId} onChange={event => onChange({ ...value, sampleRevisionId: event.target.value })}>
        <option value="">No factory sample revision</option>
        {revisions.map(({ sample, revision }) => <option key={revision.id} value={revision.id}>{sample.factory} · {sample.sampleNumber} · Revision {revision.number}</option>)}
      </select></label>
    </>}
    <label>Supplier or factory<input maxLength={100} value={value.manufacturer} onChange={event => onChange({ ...value, manufacturer: event.target.value })}/></label>
    <label>Sample notes<textarea maxLength={1200} value={value.sampleNotes} onChange={event => onChange({ ...value, sampleNotes: event.target.value })}/></label>
  </fieldset>;
}
