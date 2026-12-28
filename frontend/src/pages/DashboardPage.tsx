import { ArrowRight, ArrowUpRight, BadgeCheck, CircleAlert, Clock3, FileText, Files, Upload } from "lucide-react";
import type { ActivityLogEntry, AppScreen, ReviewFilter, DocumentRecord, ExtractionFieldItem } from "../types/workspace.js";
import { StatusBadge } from "../components/ui/StatusBadge.js";

interface DashboardPageProps {
  documents: DocumentRecord[];
  fields: ExtractionFieldItem[];
  activity: ActivityLogEntry[];
  filing: string;
  onNavigate: (screen: AppScreen, filter?:ReviewFilter) => void;
  onReview: (documentId:string) => void;
}

export function DashboardPage({ documents, fields, activity, filing, onNavigate, onReview }: DashboardPageProps) {
  const now = new Date();
  const period = now.getHours()<12 ? "morning" : now.getHours()<17 ? "afternoon" : "evening";
  const approved = fields.filter(field=>["approved","edited"].includes(field.reviewStatus)).length;
  const pending = fields.filter(field=>field.reviewStatus==="pending").length;
  const conflicts = fields.filter(field=>field.validationStatus==="conflict").length;
  const failed = documents.filter(doc=>doc.processingStatus==="failed").length;
  const progress = fields.length ? Math.round(approved*100/fields.length) : 0;
  const recent = [...documents].sort((a,b)=>Date.parse(b.uploadedAt)-Date.parse(a.uploadedAt)).slice(0,5);
  const metrics = [
    {label:"Documents", count:documents.length, icon:Files, screen:"documents", tone:"blue", filter:"all"},
    {label:"Pending review", count:pending, icon:Clock3, screen:"extraction", tone:"amber", filter:"pending"},
    {label:"Conflicts", count:conflicts, icon:CircleAlert, screen:"extraction", tone:"rose", filter:"conflict"},
    {label:"Verified fields", count:approved, icon:BadgeCheck, screen:"extraction", tone:"mint", filter:"verified"},
  ] as const;
  return <div className="desk overview">
    <div className="heading">
      <div>
        <p className="today">{now.toLocaleDateString("en-IN",{weekday:"long",day:"numeric",month:"long",year:"numeric"})}</p>
        <h1>Good {period}<span className="sr-only">Document Intelligence Dashboard</span></h1>
      </div>
      <button className="action" onClick={()=>onNavigate("documents")}><Upload size={17}/> Upload files</button>
    </div>
    <section className="filing-progress">
      <div className="ribbons" aria-hidden="true">{Array.from({length:24},(_,i)=>
        <i key={i} style={{transform:"rotate("+(-19+i*1.55)+"deg) translateY("+i*3+"px)"}}/>)}</div>
      <div className="progress-copy">
        <h2>{filing} · Verification progress</h2>
        <div className="fraction"><strong>{approved}</strong> / {fields.length} <span>fields verified</span></div>
        <div className="track" role="progressbar" aria-label="Verification" aria-valuenow={progress}>
          <div style={{width:progress+"%"}}/>
        </div>
        <button className="review-link" onClick={()=>onNavigate(fields.length?"extraction":"documents")}>
          {fields.length?"Open review":"Add documents"} <ArrowRight size={16}/>
        </button>
      </div>
      <div className="dial" style={{backgroundImage:"conic-gradient(#fff "+progress+"%, #ffffff20 0)"}}>
        <strong>{progress}%</strong>
      </div>
    </section>
    <div className="scorecards">
      {metrics.map(({label,count,icon:Icon,screen,tone,filter})=>
        <button key={tone} className={"score "+tone} onClick={()=>onNavigate(screen,filter)}>
          <span><Icon size={20}/></span><ArrowUpRight size={17}/>
          <strong key={count}>{count}</strong>{label}
        </button>)}
    </div>
    {failed>0 && <button className="mt-4 text-rose-200" onClick={()=>onNavigate("documents")}>{failed} failed uploads · View files</button>}
    <section className="ledger recents">
      <div className="heading"><h2>Recent documents</h2>
        <button className="review-link" onClick={()=>onNavigate("documents")}>View all <ArrowRight size={15}/></button>
      </div>
      {!recent.length && <p className="muted px-6 pb-6">Uploaded files will appear here.</p>}
      {recent.map(doc=><button key={doc.id} className="file-row w-full text-left" onClick={()=>onReview(doc.id)}>
        <div className={"file-icon "+doc.fileType}><FileText size={19}/></div>
        <div className="min-w-0 flex-1"><div className="truncate">{doc.filename}</div>
          <small>{doc.docType.replaceAll("_"," ")} · {new Date(doc.uploadedAt).toLocaleDateString("en-IN",{day:"numeric",month:"short"})}</small>
        </div>
        <div className="file-state"><StatusBadge status={doc.processingStatus}/></div><ArrowUpRight size={16}/>
      </button>)}
    </section>
    {!!activity.length && <details className="ledger p-5 mt-5"><summary>Recent activity</summary>
      {activity.map(item=><p className="muted" key={item.id}>{item.actor} · {item.action} · {item.target}</p>)}</details>}
  </div>;
}
