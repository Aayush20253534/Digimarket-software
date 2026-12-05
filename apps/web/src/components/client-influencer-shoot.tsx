"use client";
import {useCallback,useEffect,useState} from "react";
import {CalendarDays,Check,RefreshCw,Users,Video} from "lucide-react";
import {useAuth} from "@/components/auth-provider";
import {Spinner} from "@/components/ui";

type Cycle={from:string;to:string;status:"current"|"previous"|"upcoming";videoCount:number;note:string;version:number;updatedAt:string|null;updatedBy:string|null};
type Report={selectedFrom:string|null;cycles:Cycle[];orphaned:{from:string;videoCount:number;note:string}[]};
const formatDate=(value:string)=>new Date(value+"T00:00:00Z").toLocaleDateString("en-IN",{day:"numeric",month:"short",year:"numeric",timeZone:"UTC"});
const valid=(value:string)=>/^(0|[1-9][0-9]{0,4})$/.test(value)&&Number(value)<=10000;

export function ClientInfluencerShoot({clientId}:{clientId:string}){
 const {session,request}=useAuth();
 const canEdit=!!session?.identity.permissions.includes("clients.edit");
 const [data,setData]=useState<Report|null>(null),[selected,setSelected]=useState("");
 const [count,setCount]=useState("0"),[note,setNote]=useState("");
 const [loading,setLoading]=useState(true),[saving,setSaving]=useState(false);
 const [error,setError]=useState(""),[success,setSuccess]=useState("");
 const cycle=data?.cycles.find(c=>c.from===selected);
 const load=useCallback(async(preferred?:string)=>{
  setLoading(true);setError("");
  try{
   const result=await request<Report>("/clients/"+clientId+"/influencer-shoot");
   if(!Array.isArray(result?.cycles))throw Error("Influencer Shoot API update required.");
   const row=result.cycles.find(c=>c.from===preferred)??result.cycles.find(c=>c.from===result.selectedFrom)??result.cycles[0];
   setData(result);setSelected(row?.from??"");setCount(String(row?.videoCount??0));setNote(row?.note??"");
  }catch(e){setData(null);setError(e instanceof Error?e.message:"Could not load influencer shoot");}
  finally{setLoading(false);}
 },[clientId,request]);
 useEffect(()=>{if(session)void load();},[session,load]);
 function choose(from:string){
  const row=data?.cycles.find(c=>c.from===from);if(!row)return;
  setSelected(from);setCount(String(row.videoCount));setNote(row.note);setError("");setSuccess("");
 }
 async function save(){
  if(!cycle||!valid(count)||saving)return;
  setSaving(true);setError("");setSuccess("");
  try{
   await request("/clients/"+clientId+"/influencer-shoot/"+cycle.from,{method:"PUT",body:{videoCount:Number(count),note:note.trim(),version:cycle.version}});
   await load(cycle.from);setSuccess("Influencer video count saved for this service cycle.");
  }catch(e){setError(e instanceof Error?e.message:"Could not save influencer video count");}
  finally{setSaving(false);}
 }
 const dirty=!!cycle&&(Number(count)!==cycle.videoCount||note.trim()!==cycle.note||cycle.version===0);
 if(!session)return <Spinner label="Checking influencer shoot access…"/>;
 return <section className="aw-client-panel space-y-5" aria-label="Client influencer shoot">
  <div className="aw-client-panel-heading">
   <div><h2 className="flex items-center gap-2"><Users size={21}/>Influencer Shoot</h2>
    <p>Record the total number of influencer videos shot in the entire client service cycle. No weekly breakdown.</p></div>
   <div className="flex flex-wrap items-end gap-2">
    <label className="text-sm space-y-1"><span className="block">Client service cycle</span>
     <select className="field" value={selected} disabled={loading||saving||!data?.cycles.length} onChange={e=>choose(e.target.value)}>
      {!data?.cycles.length&&<option value="">No service cycle</option>}
      {data?.cycles.map(c=><option key={c.from} value={c.from}>{formatDate(c.from)} – {formatDate(c.to)}</option>)}
     </select>
    </label>
    <button className="aw-client-btn" type="button" disabled={loading||saving} onClick={()=>void load(selected)}><RefreshCw size={15}/>Refresh</button>
   </div>
  </div>
  {error&&<p role="alert" className="aw-client-alert">{error}</p>}
  {success&&<p role="status" className="aw-client-success">{success}</p>}
  {loading?<Spinner label="Loading influencer shoot…"/>:data&&<>{cycle?<>
   <div className="aw-client-cycle-summary"><strong>{formatDate(cycle.from)} – {formatDate(cycle.to)}</strong><span>{cycle.status[0]!.toUpperCase()+cycle.status.slice(1)} cycle · Entire service period</span></div>
   <div className="aw-client-statrow">
    <div className="aw-client-stat"><Video size={18}/><span>Influencer videos shot this cycle</span><strong>{cycle.videoCount.toLocaleString("en-IN")}</strong></div>
    <div className="aw-client-stat"><CalendarDays size={18}/><span>Record status</span><strong>{cycle.version?"Recorded":"Not recorded"}</strong></div>
   </div>
   {canEdit?<form className="aw-client-form" onSubmit={e=>{e.preventDefault();void save();}}>
    <div className="aw-client-form-grid">
     <label>Total influencer videos shot<input className="field" type="number" min="0" max="10000" step="1" required disabled={saving} value={count} onChange={e=>setCount(e.target.value)}/></label>
     <label>Notes (optional)<textarea className="field" rows={2} maxLength={500} disabled={saving} value={note} placeholder="Influencer names or shoot details" onChange={e=>setNote(e.target.value)}/></label>
    </div>
    <div className="aw-client-actions"><button className="aw-client-primary" type="submit" disabled={saving||!valid(count)||!dirty}><Check size={16}/>{saving?"Saving…":"Save cycle"}</button></div>
   </form>:<p className="aw-client-muted">{cycle.note||"No notes recorded."}</p>}
   {cycle.updatedBy&&<p className="aw-client-muted text-sm">Last updated by {cycle.updatedBy}</p>}
   <p className="aw-client-muted text-sm">This count is independent of normal video readiness and does not carry forward to the next cycle. It is a manually recorded total of influencer videos shot.</p>
  </>:<p className="aw-client-muted">No valid client service period is recorded. Set agreement dates before entering influencer videos.</p>}
  {data.orphaned.length>0&&<div className="aw-client-muted"><strong>Preserved historical records outside current agreement dates (read-only)</strong>{data.orphaned.map(row=><p key={row.from}>{formatDate(row.from)}: {row.videoCount} influencer videos {row.note}</p>)}</div>}
  </>}
 </section>;
}
