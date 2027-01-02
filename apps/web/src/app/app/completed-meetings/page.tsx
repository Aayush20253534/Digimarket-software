"use client";

import Link from "next/link";
import {useCallback,useEffect,useRef,useState} from "react";
import {CalendarCheck,ChevronLeft,ChevronRight,ClipboardList,RefreshCw,Search} from "lucide-react";
import {leadCycles,cycleLabel} from "@digimarket/contracts";
import {useAuth} from "@/components/auth-provider";
import {AWNotice} from "@/components/aw-ui";
import {SalesWorkspaceNav} from "@/components/sales-workspace-nav";
import {MeetingDiscovery} from "@/components/meeting-discovery";

type EventRow={id:string;leadId:string;createdAt:string;note:string|null;metadata:{scheduledAt:string;meetingOutcome:string;meetingType?:string;toStatus?:string};lead:{businessName:string;contactName:string|null;status:string}};
type Result={items:EventRow[];total:number;nextCursor:string|null};
const labels:Record<string,string>={DECISION_PENDING:"Decision pending",AGREEMENT_PENDING:"Agreement pending",FOLLOW_UP:"Further follow-up",APPROVED:"Approved",REJECTED:"Rejected",DORMANT:"Dormant Leads"};
const formatDate=(iso:string)=>new Date(iso).toLocaleString("en-IN",{timeZone:"Asia/Kolkata",dateStyle:"medium",timeStyle:"short"});

export default function CompletedMeetingsPage(){
 const {session,request}=useAuth();
 const canRead=!!session?.identity.permissions.includes("leads.read");
 const [cycles,setCycles]=useState(()=>leadCycles());
 const [cycle,setCycle]=useState("total");
 const selectedCycle=cycles.find(c=>c.key===cycle);
 const [query,setQuery]=useState(""),[search,setSearch]=useState("");
 const [cursor,setCursor]=useState<string|null>(null),[previous,setPrevious]=useState<(string|null)[]>([]);
 const [result,setResult]=useState<Result|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState("");
 const [discovery,setDiscovery]=useState<EventRow|null>(null);
 const sequence=useRef(0);
 const reset=()=>{sequence.current++;setCursor(null);setPrevious([]);setResult(null);setLoading(true);};
 useEffect(()=>{const refresh=()=>setCycles(old=>{const next=leadCycles();return next[0]?.key===old[0]?.key?old:next;});const timer=window.setInterval(refresh,60_000);window.addEventListener("focus",refresh);return()=>{window.clearInterval(timer);window.removeEventListener("focus",refresh);};},[]);
 useEffect(()=>{const timer=window.setTimeout(()=>{setSearch(query.trim());setCursor(null);setPrevious([]);},200);return()=>window.clearTimeout(timer);},[query]);
 const load=useCallback(async(force=true)=>{
   if(!canRead){setLoading(false);return;}
   const seq=++sequence.current;
   setLoading(true);setError("");
   try{
     const q=new URLSearchParams({limit:"20"});
     if(selectedCycle){q.set("from",selectedCycle.from);q.set("to",selectedCycle.to);}
     if(search)q.set("q",search);
     if(cursor)q.set("cursor",cursor);
     const data=await request<Result>("/leads/meetings/completed?"+q,{cache:force?"reload":"prefer"});
     if(seq===sequence.current)setResult(data);
   }catch(e){if(seq===sequence.current){setResult(null);setError(e instanceof Error?e.message:"Unable to load completed meetings.");}}
   finally{if(seq===sequence.current)setLoading(false);}
 },[canRead,request,selectedCycle,search,cursor]);
 useEffect(()=>{void load(false);return()=>{sequence.current++;};},[load]);
 function selectCycle(value:string){if(value===cycle)return;reset();setCycle(value);}
 if(!session)return <p role="status" className="aw-meetings-loading">Checking meeting access…</p>;
 return <div className="aw-meetings-page aw-followups-v2 aw-meetings-v2" data-testid="completed-meetings-page">
   <header className="aw-meetings-header"><div><p className="aw-eyebrow">LEADS CRM / HISTORY</p><h1 className="aw-meetings-title">Completed Meetings</h1><p className="aw-meetings-description">Recorded meetings and saved discovery forms · Indian Standard Time</p></div><button type="button" className="aw-meetings-refresh" aria-label="Refresh completed meetings" disabled={loading||!canRead} onClick={()=>void load()}><RefreshCw size={16}/>Refresh</button></header>
   <SalesWorkspaceNav/>
   {!canRead?<AWNotice tone="error">You do not have permission to view leads.</AWNotice>:<>
   <div className="aw-followup-tools">
     <div className="aw-followup-tool-row">
       <button type="button" className={cycle==="total"?"btn-primary":"btn-secondary"} aria-pressed={cycle==="total"} onClick={()=>selectCycle("total")}><CalendarCheck size={16}/>Total</button>
       <select className="field" aria-label="Completed meeting cycle" value={cycle} onChange={e=>selectCycle(e.target.value)}><option value="total">All cycles</option>{cycles.map((c,i)=><option key={c.key} value={c.key}>{cycleLabel(c.key)} · {i===0?"Current":"Completed"}</option>)}</select>
       <label className="aw-followup-search"><Search size={17}/><input aria-label="Search completed meetings" placeholder="Search business, contact or phone" value={query} maxLength={100} onChange={e=>setQuery(e.target.value)}/></label>
       <button type="button" className="btn-secondary" onClick={()=>{setQuery("");setSearch("");setCursor(null);setPrevious([]);}}>Clear search</button>
     </div>
     <p className="aw-followup-hint">Cycle is based on the date the meeting outcome was recorded. Includes earlier CRM transitions to post-meeting decision stages. Reschedules and no-shows stay in Meeting history.</p>
   </div>
   {error&&<AWNotice tone="error">{error}</AWNotice>}
   <section className="aw-meetings-register" aria-label="Completed meetings register">
     <div className="aw-followup-register-head"><strong>{selectedCycle?cycleLabel(selectedCycle.key):"All-time completed meetings"}</strong><span>{loading?"Loading…":result?result.total+" completed meetings":"Unavailable"}</span></div>
     <div className="aw-meetings-scroll"><table className="aw-meetings-table" aria-label="Completed meetings" aria-busy={loading}><thead><tr>{["Business / contact","Scheduled date & time","Outcome","Meeting notes","Recorded","Saved form"].map(label=><th scope="col" key={label}>{label}</th>)}</tr></thead><tbody>
     {!loading&&result?.items.map(row=><tr key={row.id}><td><Link className="aw-meetings-business aw-meeting-business" href={"/app/leads?focus="+encodeURIComponent(row.leadId)}>{row.lead.businessName}</Link><small className="aw-meeting-type">{row.lead.contactName||"Contact not recorded"}</small></td><td>{formatDate(row.metadata.scheduledAt)}</td><td>{row.metadata.meetingOutcome==="STAGE_CHANGED"?<>{labels[row.metadata.toStatus??""]??row.metadata.toStatus}<small className="aw-meeting-type">CRM stage change</small></>:labels[row.metadata.meetingOutcome]??row.metadata.meetingOutcome}</td><td className="aw-followup-note">{row.note||"—"}</td><td>{formatDate(row.createdAt)}</td><td><button type="button" className="btn-secondary aw-discovery-launch" aria-label={"View saved form for "+row.lead.businessName} onClick={()=>setDiscovery(row)}><ClipboardList size={16}/>View form</button></td></tr>)}
     </tbody></table></div>
     {!loading&&!error&&result?.items.length===0&&<p className="aw-meetings-empty">No completed meetings match this selection.</p>}
     <nav className="aw-meetings-pagination" aria-label="Completed meetings pages"><button type="button" disabled={loading||!previous.length} onClick={()=>{setCursor(previous.at(-1)??null);setPrevious(v=>v.slice(0,-1));}}><ChevronLeft size={16}/>Previous</button><span>Page {previous.length+1} · {result?.total??"—"} meetings</span><button type="button" disabled={loading||!result?.nextCursor} onClick={()=>{setPrevious(v=>[...v,cursor]);setCursor(result?.nextCursor??null);}}>Next<ChevronRight size={16}/></button></nav>
   </section>
   </>}
   {discovery&&<MeetingDiscovery key={discovery.id} leadId={discovery.leadId} scheduledAt={new Date(discovery.metadata.scheduledAt).toISOString()} businessName={discovery.lead.businessName} readOnly onClose={()=>setDiscovery(null)} onSaved={()=>{}}/>}
 </div>;
}
