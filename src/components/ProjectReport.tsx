import type { DevelopmentColor, DevelopmentProject } from '../data/dashboard';
import type { ProductItem } from '../data/items';
import type { FactorySample } from '../data/samples';
import { hexToRgb } from '../utils/color';
import { formatDate } from '../utils/date';
import StatusBadge from './StatusBadge';
export const reportFields = { company:'Company', category:'Product category', status:'Project status', team:'Team members',items:'Product items and selections', swatches:'Color swatches', ids:'Color IDs', formulas:'Current formulas', suppliers:'Suppliers', factories:'Factories', revisions:'Revision numbers', approvals:'Approval statuses', values:'HEX / RGB values' };
export type ReportFields = Record<keyof typeof reportFields,boolean>;
export const defaultReportFields=Object.fromEntries(Object.keys(reportFields).map(key=>[key,true])) as ReportFields;
export interface ReportSnapshot { project:DevelopmentProject;colors:DevelopmentColor[];fields:ReportFields;generatedAt:string;preparedBy:string; items:ProductItem[]; samples:FactorySample[]; linkedColors:DevelopmentColor[]; }
export default function ProjectReport({report}:{report:ReportSnapshot}){
 const {project,colors,fields,generatedAt,preparedBy}=report;
 return <article className="project-report" aria-label="Generated project report"><header className="supplier-report-header"><div><div className="report-wordmark">color<span>COSMETICS</span></div><span className="report-document-kind">PROJECT COLOR DEVELOPMENT REPORT</span></div><div className="report-document-meta"><strong>SUPPLIER REFERENCE</strong><span>Issued {formatDate(generatedAt)}</span><span>{project.id}</span></div></header><div className="supplier-report-title"><p>COLLECTION / COLOR REFERENCE</p><h2>{project.name}</h2><span>Prepared for supplier and manufacturing coordination</span></div>
 <dl className="supplier-project-facts">{fields.company&&<div><dt>Company</dt><dd>{project.company}</dd></div>}{fields.category&&<div><dt>Product category</dt><dd>{project.category}</dd></div>}{fields.status&&<div><dt>Project status</dt><dd><StatusBadge status={project.status}/></dd></div>}<div><dt>Prepared by</dt><dd>{preparedBy}</dd></div><div><dt>Last project update</dt><dd>{formatDate(project.updatedAt)}</dd></div><div><dt>Color references</dt><dd>{colors.length}</dd></div></dl>
 {fields.team&&<section className="supplier-team"><h3>Project team</h3><p>{project.members.length?project.members.join(' · '):'No team members assigned.'}</p></section>}
 <section className="supplier-color-section"><div className="supplier-section-title"><h3>Collection color references</h3><span>{colors.length} {colors.length===1?'COLOR':'COLORS'}</span></div><p className="supplier-section-description">Current references at the time this report was generated. Approval applies to each individual color revision.</p>{colors.length?<div className="supplier-color-list">{colors.map((color,index)=><article className="supplier-color-record" key={color.id}>
 {fields.swatches&&<div className="supplier-color-swatch" style={{backgroundColor:color.hex}} aria-label={`${color.name} swatch ${color.hex}`}/>}
 <div className="supplier-color-data"><div className="supplier-color-heading"><div><span className="supplier-color-index">{String(index+1).padStart(2,'0')}</span><h4>{color.name}</h4></div>{fields.approvals&&<StatusBadge status={color.status}/>}</div><dl>{fields.ids&&<div><dt>Internal color ID</dt><dd>{color.id}</dd></div>}{fields.category&&<div><dt>Product category</dt><dd>{color.productType}</dd></div>}{fields.formulas&&<div><dt>Current formula</dt><dd>{color.formula}</dd></div>}{fields.suppliers&&<div><dt>Supplier</dt><dd>{color.supplier}</dd></div>}{fields.factories&&<div><dt>Factory</dt><dd>{color.factory}</dd></div>}{fields.revisions&&<div><dt>Current revision</dt><dd>Revision {color.revision}</dd></div>}{fields.values&&<><div><dt>HEX</dt><dd>{color.hex.toUpperCase()}</dd></div><div><dt>RGB</dt><dd>{hexToRgb(color.hex).join(', ')}</dd></div></>}</dl></div></article>)}</div>:<p className="report-no-colors">No colors are currently associated with this project.</p>}</section>
 {fields.items && report.items.length > 0 && <section className="supplier-color-section"><h3>Product Items and Color Selections</h3>
  {report.items.map(item => <article className="item-card report-item" key={item.id}>
    <h4>Item #{item.number} · {item.name}</h4><p>{item.category} · {item.status}</p>
    {item.selections.map(selection => {
      const reference = report.linkedColors.find(color => color.id === selection.colorId);
      const samples = report.samples.filter(sample => sample.selectionId === selection.id);
      return <div key={selection.id} className="report-item">
        <strong>Color #{selection.number} · {selection.name}</strong>
        <p>Linked reference {reference?.name ?? selection.colorId} · {selection.colorId}{selection.pantone && ` · Pantone ${selection.pantone}`}</p>
        <p>{selection.formula}{selection.formulaVersion && ` v${selection.formulaVersion}`} · {selection.supplier} · {selection.factory} · {selection.status}</p>
        {samples.flatMap(sample => sample.revisions.map(revision => <p key={revision.id}>
          {sample.factory} · {sample.sampleNumber} · Revision {revision.number} · {revision.formula} · {revision.status}
        </p>))}
      </div>;
    })}
  </article>)}
 </section>}
 <footer className="supplier-report-footer"><p>Mock development data · Digital swatches are visual references. Verify retained physical samples and the approved revision before production.</p><div><span>COLOR COSMETICS / {project.name}</span><span>Generated {formatDate(generatedAt)}</span></div></footer></article>;
}
