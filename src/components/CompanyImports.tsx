import { useEffect, useState, type FormEvent } from 'react';
import { accountApi, accountUrl } from '../api/accounts';

const pptxMime = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
type Job = { id: string; project_id: string; source_name: string; state: string; message?: string };
type Option = { id: string; label: string };
type Shade = {
  name: string; selection_number: number; library_color_id: string; component_index: number | null;
  formula_id: string | null; supplier_id: string | null; factory_id: string | null;
};
type VisualDecision = { slide: number; label: string; disposition: 'selected' | 'excluded' | 'reused'; notes: string; color_id: string | null };
type Draft = {
  item: { item_number: string; name: string; category: string; description: string; packaging: string; production_notes: string };
  components: { name: string; description?: string; packaging?: string; production_notes?: string }[];
  shades: Shade[];
  image_ids: string[];
  visual_review_confirmed?: boolean;
  visual_decisions?: VisualDecision[];
};
type Candidate = {
  id: string; item_number: string; decision: 'review' | 'create' | 'update' | 'skip';
  source_slides: number[]; existing_item_id: string | null; existing_project_id: string | null;
  item_id: string | null; draft: Draft;
};
type Slide = { slide_number: number; evidence: { text: string; warnings: string[]; pantones: string[]; relatedItemNumbers: string[] } };
type SourceImage = { id: string; slide_number: number; evidence: { alt: string; x?: string; y?: string } };
type Preview = Job & { candidates: Candidate[]; slides: Slide[]; images: SourceImage[] };
type Choices = { projects: Option[]; colors: Option[]; formulas: Option[]; suppliers: Option[]; factories: Option[] };
const itemFields = [
  ['item_number', 'Item number'], ['name', 'Product name'], ['category', 'Category'], ['description', 'Description'],
  ['packaging', 'Packaging specifications'], ['production_notes', 'Development and production notes'],
] as const;

function CandidateEditor({ candidate, preview, choices, base, save, busy }: {
  candidate: Candidate; preview: Preview; choices: Choices; base: string; busy: boolean;
  save: (decision: 'create' | 'update' | 'skip', draft: Draft) => void;
}) {
  const [draft, setDraft] = useState(candidate.draft);
  const [decision, setDecision] = useState<'' | 'create' | 'update' | 'skip'>(candidate.decision === 'review' ? '' : candidate.decision);
  const sources = preview.slides.filter(slide => candidate.source_slides.includes(slide.slide_number));
  const images = preview.images.filter(image => candidate.source_slides.includes(image.slide_number));
  const committed = preview.state === 'committed';
  const editing = !committed && decision !== 'skip';

  const visual = draft.visual_decisions ?? [];
  const needsVisualReview = sources.some(slide => slide.evidence.warnings.length > 0);

  function changeVisual(index: number, changes: Partial<VisualDecision>) {
    setDraft({ ...draft, visual_decisions: visual.map((entry, i) => i === index ? { ...entry, ...changes } : entry) });
  }

  function editShade(index: number, changes: Partial<Shade>) {
    setDraft({ ...draft, shades: draft.shades.map((shade, i) => i === index ? { ...shade, ...changes } : shade) });
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    if (decision) save(decision, draft);
  }

  return <article className="item-card">
    <h4>{candidate.item_number} · {candidate.draft.item.name}</h4>
    <p>Slides {candidate.source_slides.join(', ')} · {candidate.decision}</p>
    {candidate.source_slides.length > 1 && <p>Repeated item number. Review all occurrences before combining the records.</p>}
    {candidate.existing_item_id && <p>{candidate.existing_project_id === preview.project_id
      ? 'This item number already exists in the destination project.'
      : 'This item number exists in another company project. Change the number or skip it.'}</p>}
    <details><summary>Source slides and images</summary>
      {sources.map(slide => <section key={slide.slide_number} className="item-card">
        <h5>Slide {slide.slide_number}</h5>
        <p style={{ whiteSpace: 'pre-wrap' }}>{slide.evidence.text}</p>
        {slide.evidence.pantones.length > 0 && <p>Pantone references: {slide.evidence.pantones.join(', ')}</p>}
        {slide.evidence.relatedItemNumbers.length > 0 && <p>Possible related item numbers: {slide.evidence.relatedItemNumbers.join(', ')}</p>}
        {slide.evidence.warnings.map(warning => <p key={warning}>{warning}</p>)}
      </section>)}
      {images.map(image => <a className="text-link" key={image.id} target="_blank" rel="noreferrer"
        href={accountUrl(`${base}/${preview.id}/images/${image.id}`)}>Slide {image.slide_number} · {image.evidence.alt || 'Embedded image'}</a>)}
    </details>
    {committed && visual.length > 0 && <details><summary>Saved visual decisions</summary>
      <ul>{visual.map((entry, index) => <li key={index}>
        Slide {entry.slide}: {entry.label} · {entry.disposition}
        {entry.color_id && ` · ${choices.colors.find(color => color.id === entry.color_id)?.label ?? 'Library reference unavailable'}`}
        {entry.notes && ` · ${entry.notes}`}
      </li>)}</ul>
    </details>}
    {!committed && <form className="item-fields" onSubmit={submit}>
      <label>Import decision<select aria-label="Import decision" required value={decision} onChange={event =>
        setDecision(event.target.value as typeof decision)}>
        <option value="">Choose an action</option><option value="create">Create new item</option>
        <option value="update">Update an item in this project</option><option value="skip">Skip item</option>
      </select></label>
      {editing && <>
        {itemFields.map(([key, label], index) => <label key={key}>{label}{index < 3
          ? <input required maxLength={160} value={draft.item[key]} onChange={event => setDraft({ ...draft, item: { ...draft.item, [key]: event.target.value } })}/>
          : <textarea maxLength={4000} value={draft.item[key]} onChange={event => setDraft({ ...draft, item: { ...draft.item, [key]: event.target.value } })}/>}</label>)}
        {decision === 'update' && <p>Updates change item fields only. Clear proposed components and shades before saving an update.</p>}
        <fieldset><legend>Components</legend>
          {draft.components.map((component, i) => <div key={i} className="item-card">
            <label>Component name<input required maxLength={160} value={component.name} onChange={event =>
              setDraft({ ...draft, components: draft.components.map((value, index) => index === i ? { ...value, name: event.target.value } : value) })}/></label>
            <button type="button" className="secondary-button" onClick={() => setDraft({ ...draft,
              components: draft.components.filter((_, index) => index !== i),
              shades: draft.shades.map(shade => ({ ...shade, component_index: shade.component_index === null || shade.component_index === i
                ? null : shade.component_index > i ? shade.component_index - 1 : shade.component_index })),
            })}>Remove component</button>
          </div>)}
          {decision !== 'update' && <button type="button" className="secondary-button" onClick={() =>
            setDraft({ ...draft, components: [...draft.components, { name: '' }] })}>Add component</button>}
        </fieldset>
        <fieldset><legend>Visual shade review</legend>
          <p>Open the original PowerPoint to review green outlines, red X marks, and layout. Record your decisions here. For each reused color on a new item, also add a shade selection linked to that library color.</p>
          <label><input type="checkbox" required={needsVisualReview} checked={Boolean(draft.visual_review_confirmed)}
            onChange={event => setDraft({ ...draft, visual_review_confirmed: event.target.checked })}/> I reviewed the original slides and visual annotations</label>
          {visual.map((entry, index) => <div className="item-card item-fields" key={index}>
            <label>Source slide<select value={entry.slide} onChange={event => changeVisual(index, { slide: Number(event.target.value) })}>
              {candidate.source_slides.map(slide => <option key={slide}>{slide}</option>)}</select></label>
            <label>Shade or annotation label<input maxLength={160} required value={entry.label}
              onChange={event => changeVisual(index, { label: event.target.value })}/></label>
            <label>Visual disposition<select aria-label="Visual disposition" value={entry.disposition}
              onChange={event => changeVisual(index, { disposition: event.target.value as VisualDecision['disposition'], color_id: null })}>
              <option value="selected">Selected</option><option value="excluded">Excluded</option><option value="reused">Reused</option>
            </select></label>
            {entry.disposition === 'reused' && <label>Reused library color<select required value={entry.color_id ?? ''}
              onChange={event => changeVisual(index, { color_id: event.target.value || null })}>
              <option value="">Choose a color</option>{choices.colors.map(color => <option key={color.id} value={color.id}>{color.label}</option>)}
            </select></label>}
            <label>Visual review notes<textarea maxLength={1000} value={entry.notes}
              onChange={event => changeVisual(index, { notes: event.target.value })}/></label>
            <button className="secondary-button" type="button" onClick={() =>
              setDraft({ ...draft, visual_decisions: visual.filter((_, i) => i !== index) })}>Remove visual decision</button>
          </div>)}
          <button className="secondary-button" type="button" disabled={visual.length >= 100} onClick={() =>
            setDraft({ ...draft, visual_decisions: [...visual, {
              slide: candidate.source_slides[0], label: '', disposition: 'selected', notes: '', color_id: null,
            }] })}>Add visual decision</button>
        </fieldset>
        <fieldset><legend>Shade selections</legend>
          {draft.shades.map((shade, i) => <div className="item-card" key={i}>
            <label>Shade name<input required value={shade.name} onChange={event => editShade(i, { name: event.target.value })}/></label>
            <label>Shade number<input type="number" required min="1" max="9999" value={shade.selection_number}
              onChange={event => editShade(i, { selection_number: Number(event.target.value) })}/></label>
            <label>Component<select value={shade.component_index ?? ''} onChange={event =>
              editShade(i, { component_index: event.target.value === '' ? null : Number(event.target.value) })}>
              <option value="">Whole item</option>{draft.components.map((component, index) => <option value={index} key={index}>{component.name}</option>)}
            </select></label>
            {([['library_color_id', 'Library color', choices.colors], ['formula_id', 'Formula version', choices.formulas],
              ['supplier_id', 'Supplier', choices.suppliers], ['factory_id', 'Factory', choices.factories]] as const)
              .map(([key, label, options]) => <label key={key}>{label}<select required={key === 'library_color_id'} value={shade[key] ?? ''}
                onChange={event => editShade(i, { [key]: event.target.value || null })}>
                <option value="">{key === 'library_color_id' ? 'Choose a library color' : 'None'}</option>
                {options.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
              </select></label>)}
            <button type="button" className="secondary-button" onClick={() =>
              setDraft({ ...draft, shades: draft.shades.filter((_, index) => index !== i) })}>Remove shade</button>
          </div>)}
          {decision !== 'update' && <button type="button" className="secondary-button" onClick={() => setDraft({ ...draft, shades: [...draft.shades, {
            name: '', selection_number: Math.max(0, ...draft.shades.map(shade => shade.selection_number)) + 1,
            library_color_id: '', component_index: null, formula_id: null, supplier_id: null, factory_id: null,
          }] })}>Add shade</button>}
        </fieldset>
        {images.length > 0 && <fieldset><legend>Photos to attach</legend>
          {images.map((image, index) => <label key={image.id}><input type="checkbox" checked={draft.image_ids.includes(image.id)}
            onChange={event => setDraft({ ...draft, image_ids: event.target.checked ? [...draft.image_ids, image.id] : draft.image_ids.filter(id => id !== image.id) })}/>
            Slide {image.slide_number} · {image.evidence.alt || `Image ${index + 1}`}</label>)}
        </fieldset>}
      </>}
      <button className="primary-button" disabled={busy}>Save review decision</button>
    </form>}
  </article>;
}

export default function CompanyImports({ companyId }: { companyId: string }) {
  const base = `/companies/${companyId}/imports`;
  const [jobs, setJobs] = useState<Job[]>([]);
  const [choices, setChoices] = useState<Choices>({ projects: [], colors: [], formulas: [], suppliers: [], factories: [] });
  const [preview, setPreview] = useState<Preview>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    async function load() {
      const [jobs, projects, colors, formulas, suppliers, factories] = await Promise.all([
        accountApi<Job[]>(base),
        accountApi<{ id: string; name: string }[]>(`/companies/${companyId}/projects`),
        accountApi<{ id: string; name: string; internal_code: string }[]>(`/companies/${companyId}/catalog/colors`),
        accountApi<{ id: string; code: string; version: string }[]>(`/companies/${companyId}/catalog/formulas`),
        accountApi<{ id: string; name: string }[]>(`/companies/${companyId}/catalog/suppliers`),
        accountApi<{ id: string; name: string }[]>(`/companies/${companyId}/catalog/factories`),
      ]);
      if (!active) return;
      const named = ({ id, name }: { id: string; name: string }) => ({ id, label: name });
      setJobs(jobs);
      setChoices({ projects: projects.map(named), colors: colors.map(entry => ({ id: entry.id, label: `${entry.internal_code} · ${entry.name}` })),
        formulas: formulas.map(entry => ({ id: entry.id, label: `${entry.code} · v${entry.version}` })), suppliers: suppliers.map(named), factories: factories.map(named) });
    }
    void load().catch(reason => { if (active) setError((reason as Error).message); });
    return () => { active = false; };
  }, [base, companyId]);

  useEffect(() => {
    if (preview?.state !== 'processing') return;
    let active = true;
    const timer = window.setInterval(() => {
      void accountApi<Preview>(`${base}/${preview.id}`).then(result => { if (active) setPreview(result); })
        .catch(reason => { if (active) setError((reason as Error).message); });
    }, 1500);
    return () => { active = false; window.clearInterval(timer); };
  }, [base, preview?.id, preview?.state]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError('');
    try { await action(); } catch (reason) { setError((reason as Error).message); } finally { setBusy(false); }
  }
  async function refresh(id: string) {
    setPreview(await accountApi<Preview>(`${base}/${id}`));
    setJobs(await accountApi<Job[]>(base));
  }
  function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const file = data.get('file');
    if (!(file instanceof File) || !file.size) return;
    void run(async () => {
      const query = new URLSearchParams({ project: String(data.get('project')), filename: file.name });
      const response = await fetch(accountUrl(`${base}?${query}`), {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': pptxMime }, body: file,
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? 'Upload failed.');
      await refresh(result.id);
      await accountApi(`${base}/${result.id}/process`, { method: 'POST' });
      await refresh(result.id);
      form.reset();
    });
  }

  return <section className="section-block item-card">
    <h2>PowerPoint imports</h2>
    <p>Upload a private draft, review the slides, and commit selected records to your company project.</p>
    {error && <p className="form-error" role="alert">{error}</p>}
    <form className="item-fields" onSubmit={upload}>
      <label>Destination project<select aria-label="Destination project" name="project" required>
        <option value="">Choose a project</option>{choices.projects.map(project => <option value={project.id} key={project.id}>{project.label}</option>)}
      </select></label>
      <label>PowerPoint file<input type="file" name="file" accept=".pptx" required/></label>
      <button className="primary-button" disabled={busy || !choices.projects.length}>Upload for review</button>
    </form>
    {jobs.length > 0 && <label>Import history<select aria-label="Import history" disabled={busy} value={preview?.id ?? ''} onChange={event => {
      const id = event.target.value;
      if (id) void run(() => refresh(id)); else setPreview(undefined);
    }}><option value="">Choose an import</option>{jobs.map(job => <option key={job.id} value={job.id}>{job.source_name}</option>)}</select></label>}
    {preview && <>
      <h3>{preview.source_name}</h3><p role="status">{preview.state}{preview.message ? ` · ${preview.message}` : ''}</p>
      <a className="text-link" href={accountUrl(`${base}/${preview.id}/source`)}>Download source document</a>
      {['uploaded', 'failed', 'processing'].includes(preview.state) && <button className="secondary-button" disabled={busy} onClick={() => void run(async () => {
        await accountApi(`${base}/${preview.id}/process`, { method: 'POST' }); await refresh(preview.id);
      })}>Process document</button>}
      {preview.candidates.map(candidate => <CandidateEditor key={candidate.id} candidate={candidate} preview={preview} choices={choices} base={base} busy={busy}
        save={(decision, draft) => void run(async () => {
          await accountApi(`${base}/${preview.id}/candidates/${candidate.id}`, { method: 'PATCH', body: { decision, draft } });
          await refresh(preview.id);
        })}/>)}
      {preview.state === 'review' && <button className="primary-button" disabled={busy || preview.candidates.some(candidate => candidate.decision === 'review')}
        onClick={() => { if (window.confirm('Commit the saved review decisions to this company project?')) void run(async () => {
          await accountApi(`${base}/${preview.id}/commit`, { method: 'POST' }); await refresh(preview.id);
        }); }}>Commit import</button>}
    </>}
  </section>;
}
