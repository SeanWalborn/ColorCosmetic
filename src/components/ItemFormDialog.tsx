import { useEffect, useRef, useState, type FormEvent } from 'react';
import { projectStatuses } from '../data/dashboard';
import type { ItemInput, ProductItem } from '../data/items';
import { useItemActions } from '../state/useItemActions';

export default function ItemFormDialog({ projectId, item, onClose }: {
  projectId: string; item?: ProductItem; onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { saveItem } = useItemActions();
  const [draft, setDraft] = useState<ItemInput>(item ?? {
    number: '', name: '', category: '', description: '', status: 'Development',
  });
  const [error, setError] = useState('');
  useEffect(() => { dialog.current?.showModal(); }, []);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      saveItem(projectId, draft, item?.id);
      onClose();
    } catch (reason) {
      setError((reason as Error).message);
    }
  }

  return <dialog ref={dialog} className="create-dialog project-form-dialog" aria-labelledby="item-form-title" onCancel={onClose}>
    <h2 id="item-form-title">{item ? 'Edit Item' : 'Add Item'}</h2>
    <form onSubmit={submit}>
      <label>Item number<input required autoFocus maxLength={40} value={draft.number} onChange={event => setDraft({ ...draft, number: event.target.value })}/></label>
      <label>Product name<input required maxLength={100} value={draft.name} onChange={event => setDraft({ ...draft, name: event.target.value })}/></label>
      <label>Product category<input required maxLength={100} value={draft.category} onChange={event => setDraft({ ...draft, category: event.target.value })}/></label>
      <label>Description<textarea required maxLength={1200} value={draft.description} onChange={event => setDraft({ ...draft, description: event.target.value })}/></label>
      <label>Development status<select value={draft.status} onChange={event => setDraft({ ...draft, status: event.target.value as ItemInput['status'] })}>
        {projectStatuses.map(status => <option key={status}>{status}</option>)}
      </select></label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="dialog-actions"><button type="button" className="secondary-button" onClick={onClose}>Cancel</button><button className="primary-button">Save Item</button></div>
    </form>
  </dialog>;
}
