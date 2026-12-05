import { useState } from 'react';
import type { DevelopmentColor } from '../data/dashboard';
import { colorUsage, findLibraryColors } from '../data/items';
import { useWorkspace } from '../state/WorkspaceContext';

export default function LibraryColorPicker({ company, value, onChange }: {
  company: string; value: string; onChange: (color: DevelopmentColor) => void;
}) {
  const [query, setQuery] = useState('');
  const { colors, items, projects } = useWorkspace();
  const companyItems = items.filter(item => projects.some(project => project.id === item.projectId && project.company === company));
  const matches = findLibraryColors(colors.filter(color => color.company === company), companyItems, query);
  const selected = colors.find(color => color.id === value && color.company === company);
  const usedBy = selected ? [...new Map(colorUsage(companyItems, selected.id).map(({ item }) => [item.id, item])).values()] : [];

  return <div className="library-link-picker">
    <label>Search library colors<input type="search" placeholder="Name, Pantone, color ID, item number, supplier" value={query} onChange={event => setQuery(event.target.value)}/></label>
    <label>Library color<select aria-label="Library color" value={matches.some(color => color.id === value) ? value : ''} onChange={event => {
      const color = matches.find(entry => entry.id === event.target.value);
      if (color) onChange(color);
    }}>
      <option value="" disabled>{matches.length ? 'Choose a color' : 'No matching colors'}</option>
      {matches.map(color => <option key={color.id} value={color.id}>{color.name} · {color.id}{color.pantone ? ` · ${color.pantone}` : ''}</option>)}
    </select></label>
    {selected && <div className="library-link-summary">
      <span className="item-swatch" style={{ backgroundColor: selected.hex }} aria-label={selected.hex}/>
      <div><strong>{selected.name} · {selected.id}</strong><p>{usedBy.length ? usedBy.map(item => `#${item.number} ${item.name}`).join(', ') : 'No linked items yet.'}</p></div>
    </div>}
  </div>;
}
