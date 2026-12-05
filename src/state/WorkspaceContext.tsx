import { createContext, useContext, useEffect, useState, type Dispatch, type SetStateAction, type ReactNode } from 'react';
import { developmentProjects, developmentColors, projectActivity, type DevelopmentProject, type DevelopmentColor, type ProjectActivity } from '../data/dashboard';
import { seedRevisions, type ColorRevision } from '../data/revisions';
import { readWorkspace, workspaceKey } from '../storage/workspace';
import type { ProductItem } from '../data/items';
import { demoItems, demoProjects, demoSamples } from '../data/demo';
import type { FactorySample } from '../data/samples';
interface WorkspaceState {
  samples: FactorySample[];
  setSamples: Dispatch<SetStateAction<FactorySample[]>>;
  items: ProductItem[];
  setItems: Dispatch<SetStateAction<ProductItem[]>>;
  persistenceError: string;
  revisions: Record<string, ColorRevision[]>;
  setRevisions: Dispatch<SetStateAction<Record<string, ColorRevision[]>>>;
  projects: DevelopmentProject[];
  colors: DevelopmentColor[];
  activity: ProjectActivity[];
  setProjects: Dispatch<SetStateAction<DevelopmentProject[]>>;
  setColors: Dispatch<SetStateAction<DevelopmentColor[]>>;
  setActivity: Dispatch<SetStateAction<ProjectActivity[]>>;
}
const WorkspaceContext = createContext<WorkspaceState | null>(null);
export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [saved] = useState(readWorkspace);
  const [persistenceError, setPersistenceError] = useState('');
  const [revisions, setRevisions] = useState<Record<string, ColorRevision[]>>(() => saved?.revisions ?? Object.fromEntries(developmentColors.map(color => [color.id, seedRevisions(color)])));
  const [samples, setSamples] = useState(saved?.samples ?? demoSamples);
  const [items, setItems] = useState(saved?.items ?? demoItems);
  const [projects, setProjects] = useState(saved?.projects ?? [...developmentProjects, ...demoProjects]);
  const [colors, setColors] = useState(saved?.colors.map(color => color.id === 'LIP-001' && color.pantone === undefined ? { ...color, pantone: '202 C' } : color) ?? developmentColors);
  const [activity, setActivity] = useState(saved?.activity ?? projectActivity);
  useEffect(() => {
    try { localStorage.setItem(workspaceKey, JSON.stringify({ projects, colors, activity, revisions, items, samples })); setPersistenceError(''); }
    catch { setPersistenceError('Workspace changes are available for this session only because browser storage is unavailable. Images are stored separately; keep this tab open to retain new color and revision associations.'); }
  }, [projects, colors, activity, revisions, items, samples]);
  return <WorkspaceContext.Provider value={{ samples, setSamples, items, setItems, persistenceError, revisions, setRevisions, projects, colors, activity, setProjects, setColors, setActivity }}>{children}</WorkspaceContext.Provider>;
}
export function useWorkspace() {
  const state = useContext(WorkspaceContext);
  if (!state) throw new Error('useWorkspace requires WorkspaceProvider');
  return state;
}
