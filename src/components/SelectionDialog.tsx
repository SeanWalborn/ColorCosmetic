import { useEffect, useRef, useState, type FormEvent } from 'react';
import { approvalStatuses, type DevelopmentColor } from '../data/dashboard';
import type { ColorSelection, SelectionInput } from '../data/items';
import { useItemActions } from '../state/useItemActions';
import { useUser } from '../state/UserContext';
import LibraryColorPicker from './LibraryColorPicker';

const fields = [
  ['name', 'Item color name'], ['pantone', 'Pantone reference'], ['formula', 'Formula identifier'],
  ['formulaVersion', 'Formula version'], ['supplier', 'Supplier'], ['factory', 'Factory'],
  ['ingredientNotes', 'Ingredient notes'],
] as const;

export default function SelectionDialog({ itemId, company, selection, newColor, onClose }: {
  itemId: string; company: string; selection?: ColorSelection; newColor?: DevelopmentColor; onClose: () => void;
}) {
  function fromColor(color: DevelopmentColor): SelectionInput {
    return { colorId: color.id, name: color.name, pantone: color.pantone ?? '', formula: color.formula,
      supplier: color.supplier, factory: color.factory, status: 'In development' };
  }
  const ref = useRef<HTMLDialogElement>(null);
  const { saveSelection } = useItemActions();
  const { can } = useUser();
  const [draft, setDraft] = useState<SelectionInput | undefined>(() => selection
    ? { ...selection, status: selection.status === 'Approved' && !can('approveColors') ? 'In development' : selection.status }
    : newColor && fromColor(newColor));
  const [error, setError] = useState('');
  useEffect(() => { ref.current?.showModal(); }, []);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!draft) return;
    try {
      saveSelection(itemId, draft, selection?.id);
      onClose();
    } catch (reason) {
      setError((reason as Error).message);
    }
  }

  return <dialog ref={ref} className="create-dialog project-form-dialog" aria-labelledby="selection-title" onCancel={onClose}>
    <h2 id="selection-title">{selection ? 'Edit Color Selection' : 'Link Existing Color'}</h2>
    <form onSubmit={submit}>
      {!selection && <LibraryColorPicker company={company} value={draft?.colorId ?? ''} onChange={color => setDraft(fromColor(color))}/>}
      {draft && <>
        {fields.map(([key, label]) => <label key={key}>{label}<input maxLength={key === 'ingredientNotes' ? 600 : 100}
          required={key === 'name' || key === 'formula' || key === 'supplier' || key === 'factory'} value={draft[key] ?? ''}
          onChange={event => setDraft({ ...draft, [key]: event.target.value })}/></label>)}
        <fieldset><legend>Special Ingredients</legend>
          {(draft.ingredients ?? []).map((ingredient, index) => <div key={index} className="form-columns">
            <label>Ingredient name<input required maxLength={100} value={ingredient.name} onChange={event => {
              const name = event.target.value;
              setDraft({ ...draft, ingredients: draft.ingredients?.map((entry, i) => i === index ? { ...entry, name } : entry) });
            }}/></label>
            <label>Description<input required maxLength={300} value={ingredient.description} onChange={event => {
              const description = event.target.value;
              setDraft({ ...draft, ingredients: draft.ingredients?.map((entry, i) => i === index ? { ...entry, description } : entry) });
            }}/></label>
            <button type="button" className="secondary-button" onClick={() => setDraft({ ...draft, ingredients: draft.ingredients?.filter((_, i) => i !== index) })}>Remove Ingredient</button>
          </div>)}
          <button type="button" className="secondary-button" onClick={() => setDraft({ ...draft, ingredients: [...(draft.ingredients ?? []), { name: '', description: '' }] })}>Add Ingredient</button>
        </fieldset>
        <label>Approval status<select value={draft.status} onChange={event => setDraft({ ...draft, status: event.target.value as SelectionInput['status'] })}>
          {approvalStatuses.filter(status => status !== 'Approved' || can('approveColors')).map(status => <option key={status}>{status}</option>)}
        </select></label>
      </>}
      {error && <p role="alert" className="form-error">{error}</p>}
      <div className="dialog-actions"><button type="button" className="secondary-button" onClick={onClose}>Cancel</button>
        <button className="primary-button" disabled={!draft}>{selection ? 'Save Selection' : 'Confirm Color Link'}</button></div>
    </form>
  </dialog>;
}
