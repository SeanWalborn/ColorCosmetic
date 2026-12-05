export const appearanceDescriptions = ['Too pink', 'Too brown', 'Too dark', 'Too light', 'Too saturated', 'Matches reference'] as const;
export const sampleStatuses = ['Submitted', 'Under Review', 'Revision Requested', 'Approved', 'Rejected'] as const;

export interface FactorySampleRevision {
  id: string;
  number: number;
  date: string;
  formula: string;
  hex: string;
  appearance: typeof appearanceDescriptions[number];
  notes: string;
  ingredients: string;
  status: typeof sampleStatuses[number];
  author: string;
  approvedBy?: string;
}

export interface FactorySample {
  id: string;
  colorId: string;
  selectionId: string;
  factory: string;
  supplier: string;
  productType: string;
  sampleNumber: string;
  revisions: FactorySampleRevision[];
}

export type SampleInput = Omit<FactorySample, 'id' | 'colorId' | 'revisions'>;
export type SampleRevisionInput = Omit<FactorySampleRevision, 'id' | 'number' | 'author' | 'approvedBy'>;
