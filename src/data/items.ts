import type { DevelopmentColor, ProjectStatus } from './dashboard';

export interface ColorSelection {
  id: string;
  number: number;
  colorId: string;
  name: string;
  pantone: string;
  formula: string;
  formulaVersion?: string;
  ingredients?: { name: string; description: string }[];
  ingredientNotes?: string;
  supplier: string;
  factory: string;
  status: DevelopmentColor['status'];
}

export interface ProductionRun {
  id: string;
  date: string;
  reference: string;
  notes: string;
}

export interface ProductItem {
  id: string;
  projectId: string;
  number: string;
  name: string;
  category: string;
  description: string;
  status: ProjectStatus;
  selections: ColorSelection[];
  productionRuns: ProductionRun[];
}

export type ItemInput = Pick<ProductItem, 'number' | 'name' | 'category' | 'description' | 'status'>;
export type SelectionInput = Omit<ColorSelection, 'id' | 'number'>;

export function colorUsage(items: ProductItem[], colorId: string) {
  return items.flatMap(item => item.selections
    .filter(selection => selection.colorId === colorId)
    .map(selection => ({ item, selection })));
}

export function findLibraryColors(colors: DevelopmentColor[], items: ProductItem[], query: string) {
  const term = query.trim().toLowerCase();
  const pantoneTerm = term.replace(/^pantone\s+/, '');
  return colors.filter(color => {
    const previousUses = colorUsage(items, color.id);
    return [color.name, color.id, color.supplier, color.pantone ?? '',
      ...previousUses.flatMap(({ item, selection }) => [item.number, selection.name, selection.pantone, selection.supplier]),
    ].some(value => value.toLowerCase().includes(term)) ||
      !!pantoneTerm && [color.pantone ?? '', ...previousUses.map(({ selection }) => selection.pantone)]
        .some(value => value.toLowerCase().includes(pantoneTerm));
  });
}
