import { approvalStatuses, projectStatuses } from '../data/dashboard';
import type { ItemInput, ProductionRun, ProductItem, SelectionInput } from '../data/items';
import { useUser } from './UserContext';
import { useWorkspace } from './WorkspaceContext';

export function useItemActions() {
  const { items, setItems, projects, colors, setSamples } = useWorkspace();
  const { can, requirePermission } = useUser();

  function changeItem(itemId: string, change: (item: ProductItem) => ProductItem) {
    setItems(previous => previous.map(item => item.id === itemId ? change(item) : item));
  }

  function saveItem(projectId: string, input: ItemInput, itemId?: string) {
    requirePermission('manageProjects');
    if (!projects.some(project => project.id === projectId) ||
      (itemId && !items.some(item => item.id === itemId && item.projectId === projectId))) {
      throw new Error('This project or item no longer exists.');
    }
    const number = input.number.trim();
    const name = input.name.trim();
    const category = input.category.trim();
    const description = input.description.trim();
    if (!/^[a-z0-9][a-z0-9_-]{0,39}$/i.test(number) || !name || !category || !description ||
        !projectStatuses.includes(input.status)) {
      throw new Error('Enter an item number, product name, category, description, and valid status.');
    }
    if (items.some(item => item.id !== itemId && item.number.toUpperCase() === number.toUpperCase())) {
      throw new Error('That item number is already in use.');
    }
    const fields = { number, name, category, description, status: input.status };
    if (itemId) changeItem(itemId, item => ({ ...item, ...fields }));
    else setItems(previous => [...previous, {
      ...fields, id: crypto.randomUUID(), projectId, selections: [], productionRuns: [],
    }]);
  }

  function removeItem(itemId: string) {
    requirePermission('manageProjects');
    const selectionIds = new Set(items.find(item => item.id === itemId)?.selections.map(selection => selection.id));
    setSamples(previous => previous.map(sample => selectionIds.has(sample.selectionId) ? { ...sample, selectionId: '' } : sample));
    setItems(previous => previous.filter(item => item.id !== itemId));
  }

  function saveSelection(itemId: string, input: SelectionInput, selectionId?: string) {
    requirePermission('editColors');
    const item = items.find(entry => entry.id === itemId);
    const project = projects.find(entry => entry.id === item?.projectId);
    const color = colors.find(entry => entry.id === input.colorId);
    const existing = item?.selections.find(selection => selection.id === selectionId);
    if (!item || !project || !color || color.company !== project.company || (selectionId && !existing)) {
      throw new Error('Choose an available color from this company’s library.');
    }
    const fields = {
      ...input, name: input.name.trim(), pantone: input.pantone.trim(), formula: input.formula.trim(),
      supplier: input.supplier.trim(), factory: input.factory.trim(),
    };
    if (!fields.name || !fields.formula || !fields.supplier || !fields.factory || !approvalStatuses.includes(fields.status)) {
      throw new Error('Enter a name, formula, supplier, factory, and valid approval status.');
    }
    if (fields.status === 'Approved' && !can('approveColors')) {
      throw new Error('Only Administrators can approve item colors.');
    }
    if (fields.ingredients?.some(ingredient => !ingredient.name.trim() || !ingredient.description.trim())) {
      throw new Error('Complete the name and description for each ingredient.');
    }
    const id = selectionId ?? crypto.randomUUID();
    changeItem(itemId, current => ({
      ...current,
      selections: selectionId
        ? current.selections.map(selection => selection.id === selectionId ? { ...selection, ...fields } : selection)
        : [...current.selections, { ...fields, id, number: Math.max(0, ...current.selections.map(selection => selection.number)) + 1 }],
    }));
  }

  function unlinkSelection(itemId: string, selectionId: string) {
    requirePermission('editColors');
    setSamples(previous => previous.map(sample => sample.selectionId === selectionId ? { ...sample, selectionId: '' } : sample));
    changeItem(itemId, item => ({ ...item, selections: item.selections.filter(selection => selection.id !== selectionId) }));
  }

  function addProductionRun(itemId: string, input: Omit<ProductionRun, 'id'>) {
    requirePermission('manageProjects');
    const reference = input.reference.trim();
    const date = new Date(input.date + 'T00:00:00Z');
    if (!reference || !/^\d{4}-\d{2}-\d{2}$/.test(input.date) ||
        Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== input.date) {
      throw new Error('Enter a production date and a batch or order reference.');
    }
    const run = { ...input, id: crypto.randomUUID(), reference, notes: input.notes.trim() };
    changeItem(itemId, item => ({ ...item, productionRuns: [...item.productionRuns, run] }));
  }

  return { saveItem, removeItem, saveSelection, unlinkSelection, addProductionRun };
}
