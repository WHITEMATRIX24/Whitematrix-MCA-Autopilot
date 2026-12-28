import { Sun, Moon, Bell, Building2, ChevronDown, Search, Check, UserRound } from "lucide-react";
import type { CompanyRecord, DataMode } from "../../types/workspace.js";

import {useEffect,useRef,useState} from "react";
import {listFormProfiles} from "@mca-autopilot/schemas";

interface TopbarProps {
  light:boolean;
  toggleLight:()=>void;
  pending:number;
  conflicts:number;
  openReview:()=>void;
  filing:string;
  changeFiling:(form:string)=>void;
  companies: CompanyRecord[];
  selectedCompanyId: string;
  onSelectCompany: (companyId: string) => void;
  dataMode: DataMode;
  onToggleDataMode: (mode: DataMode) => void;
  liveApiConnected: boolean;
  officeRole?: string;
  onSignOut?: () => void;
}

export function Topbar({
  light, toggleLight, pending, conflicts, openReview, filing,changeFiling,companies,
  selectedCompanyId,
  onSelectCompany,
  dataMode,
  onToggleDataMode,
  liveApiConnected,
  officeRole,
  onSignOut,
}: TopbarProps) {
  const selected = companies.find((c) => c.id === selectedCompanyId);

  const [menu,setMenu]=useState("");
  const [query,setQuery]=useState("");
  const header=useRef<HTMLElement>(null);
  useEffect(()=>{
    function close(e:Event){if(!header.current?.contains(e.target as Node))setMenu("")}
    document.addEventListener("pointerdown",close);
    return ()=>document.removeEventListener("pointerdown",close);
  },[]);
  const results=companies.filter(c=>(c.name+" "+c.cin).toLowerCase().includes(query.trim().toLowerCase()));
  return <header ref={header} className="bar" onKeyDown={e=>{if(e.key==="Escape")setMenu("")}}
    onBlur={e=>{if(e.relatedTarget && !e.currentTarget.contains(e.relatedTarget))setMenu("")}}>
    <button className="client" aria-expanded={menu==="client"} onClick={()=>{setQuery("");setMenu(menu==="client"?"":"client")}}>
      <Building2 size={17}/><span className="truncate">{selected?.name || "Select company"}</span><ChevronDown size={14}/>
    </button>
    {menu==="client" && <div className="fly clients">
      <label><Search size={15}/><input autoFocus placeholder="Company name or CIN" value={query} onChange={e=>setQuery(e.target.value)}/></label>
      {results.map(c=><button key={c.id} onClick={()=>{onSelectCompany(c.id);setMenu("")}}>
        <span>{c.name}<small>{c.cin} · {c.companyType}</small></span>{c.id===selectedCompanyId && <Check size={16}/>}
      </button>)}
      {!results.length && <p className="p-3">No companies found</p>}
    </div>}
    {dataMode==="live" && <label className="filing"><span>Filing</span>
      <select aria-label="Target filing" value={filing} onChange={e=>changeFiling(e.target.value)}>
        {listFormProfiles().filter(p=>!officeRole || p.formType==="AOC-4").map(p=><option key={p.formType} value={p.formType}>{p.formType}{p.status==="placeholder"?" · Draft":""}</option>)}
      </select></label>}
    <div className="ml-auto flex items-center gap-4">
      {dataMode==="demo"?<span className="demo-tag">Demo<span className="hidden sm:inline"> Mode • Synthetic Data</span></span>:
      <span className={liveApiConnected?"online":"offline"}>{liveApiConnected?"Live":"Offline"}</span>}
      <button className="theme-switch" role="switch" aria-checked={light} aria-label="Light mode"
        title={light?"Turn light mode off":"Turn light mode on"} onClick={()=>{setMenu("");toggleLight()}}>
        <Sun size={15}/><Moon size={15}/>
      </button>
      <button className="alerts" aria-label="Review notifications" aria-expanded={menu==="alerts"}
        onClick={()=>setMenu(menu==="alerts"?"":"alerts")}>
        <Bell size={18}/>{(pending>0 || conflicts>0) && <i/>}
      </button>
      {import.meta.env.VITE_PILOT!=="true"&&<button className="account" aria-label="Workspace settings" aria-expanded={menu==="account"} onClick={()=>setMenu(menu==="account"?"":"account")}><UserRound size={16}/></button>}
    </div>
    {menu==="alerts" && <div className="fly alerts-panel">
      <p className="p-3">{pending} pending fields · {conflicts} conflicts</p>
      <button onClick={()=>{setMenu("");openReview()}}>Open review</button>
    </div>}
    <div className="fly settings" hidden={menu!=="account"}>
      <p className="p-3 capitalize">{officeRole?.replaceAll("_"," ") || "CA Partner"}</p>
      {onSignOut?<button onClick={onSignOut}>Sign out</button>:(["live","demo"] as const).map(mode=>
        <button key={mode} onClick={()=>{onToggleDataMode(mode);setMenu("")}}>{mode==="live"?"Live API":"Demo"}{mode===dataMode&&<Check size={14}/>}</button>)}
    </div>
  </header>;
}
