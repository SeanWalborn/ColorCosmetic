import type { DevelopmentProject } from './dashboard';
import type { ProductItem } from './items';
import type { FactorySample } from './samples';

const date = '2026-10-15T15:20:00-07:00';
export const demoProjects: DevelopmentProject[] = [
  { id: 'fall-lipstick', name: 'Fall Lipstick Collection', category: 'Lip color', status: 'Review',
    description: 'Review autumn lipstick finishes with our formulation partners.', company: 'Aurelia Beauty',
    members: ['Alex Morgan', 'Maya Patel'], createdAt: date, updatedAt: date },
  { id: 'holiday', name: 'Holiday Collection', category: 'Lip color', status: 'Development',
    description: 'Build a holiday palette across satin lipstick and tinted lip oils.', company: 'Aurelia Beauty',
    members: ['Maya Patel', 'Sofia Chen'], createdAt: date, updatedAt: date },
];

export const demoItems: ProductItem[] = [
  {
    id: 'demo-item-26909', projectId: 'summer-lip', number: '26909', name: 'Satin Lipstick', category: 'Lipstick',
    description: 'A buildable satin lipstick for the summer collection.', status: 'Review', productionRuns: [],
    selections: [
      { id: 'demo-26909-color-1', number: 1, colorId: 'LIP-001', name: 'Guava Kiss', pantone: '202 C',
        formula: 'SL-204', formulaVersion: '2', supplier: 'Milano Color Labs', factory: 'Coco', status: 'Approved',
        ingredients: [{ name: 'Castor oil', description: 'Adds slip and helps disperse the pigment blend.' }],
        ingredientNotes: 'Evaluate payoff on a neutral substrate under consistent lighting.' },
    ],
  },
  {
    id: 'demo-item-25438', projectId: 'summer-lip', number: '25438', name: 'Tinted Lip Oil', category: 'Lip oil',
    description: 'A sheer lip oil using the same shade reference as the satin lipstick.', status: 'Development', productionRuns: [],
    selections: [
      { id: 'demo-25438-color-1', number: 1, colorId: 'LIP-001', name: 'Watermelon Dew', pantone: '202 C',
        formula: 'LO-103', formulaVersion: '1', supplier: 'Milano Color Labs', factory: 'Coco', status: 'In development' },
    ],
  },
];

export const demoSamples: FactorySample[] = [
  {
    id: 'demo-lanxi', colorId: 'LIP-001', selectionId: 'demo-26909-color-1',
    factory: 'Lanxi', supplier: 'Milano Color Labs', productType: 'Lipstick', sampleNumber: 'LX-26909',
    revisions: [
      { id: 'demo-lanxi-1', number: 1, date: '2026-10-12', formula: 'SL-204-LX-A', hex: '#ab596d',
        appearance: 'Too pink', notes: 'Cool pink undertone visible after two passes.', ingredients: '', status: 'Revision Requested', author: 'Maya Patel' },
      { id: 'demo-lanxi-2', number: 2, date: '2026-10-15', formula: 'SL-204-LX-B', hex: '#985565',
        appearance: 'Too pink', notes: 'Reduced pink cast. Retained sample needs a second review.', ingredients: '', status: 'Under Review', author: 'Maya Patel' },
    ],
  },
  {
    id: 'demo-meko', colorId: 'LIP-001', selectionId: 'demo-26909-color-1',
    factory: 'Meko', supplier: 'Milano Color Labs', productType: 'Lipstick', sampleNumber: 'MK-26909',
    revisions: [
      { id: 'demo-meko-1', number: 1, date: '2026-10-14', formula: 'SL-204-MK-A', hex: '#784f43',
        appearance: 'Too brown', notes: 'Warm brown cast after drying.', ingredients: '', status: 'Revision Requested', author: 'Maya Patel' },
    ],
  },
  {
    id: 'demo-coco', colorId: 'LIP-001', selectionId: 'demo-26909-color-1',
    factory: 'Coco', supplier: 'Milano Color Labs', productType: 'Lipstick', sampleNumber: 'CC-26909',
    revisions: [
      { id: 'demo-coco-1', number: 1, date: '2026-10-15', formula: 'SL-204-CC-B', hex: '#862633',
        appearance: 'Matches reference', notes: 'Closest visual match across retained drawdowns.', ingredients: 'Castor oil',
        status: 'Approved', author: 'Maya Patel', approvedBy: 'Alex Morgan' },
    ],
  },
];
