"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import Link from "next/link";
import {MessageCircle,RefreshCw,CheckCircle2,AlertTriangle,ShieldCheck,ArrowLeft,ChevronLeft,ChevronRight} from "lucide-react";
import {useAuth} from "@/components/auth-provider";
import {SalesWorkspaceNav} from "@/components/sales-workspace-nav";
import {ApiError} from "@/lib/api";

type Source="META_VERIFIED"|"META_PROBABLE"|"GOOGLE_PROBABLE"|"OTHER_UNKNOWN";
type Resolution="PENDING"|"ACCEPTED"|"DISMISSED"|"EXISTING";
type VisibleResolution="PENDING"|"ACCEPTED";
type Intent="ENQUIRY"|"NON_LEAD"|"REVIEW";
type LeadSource="META_LEADS"|"GOOGLE_ADS"|"WHATSAPP_OTHER"|"REFERRAL"|"COLD_CALL"|"COLD_MESSAGE";
type Row={id:string;normalizedPhone:string;source:Source;intent:Intent;resolution:Resolution;method:"RULE"|"AI";reason:string;preview:string;adId:string|null;campaignId:string|null;evidence:string|null;leadId:string|null;lastSeenAt:string;version:number;triageState?:string;triageTurns?:number};
type Result={items:Row[];total:number;counts:{source:Source;resolution:Resolution;intent:Intent;_count:{_all:number}}[];automatic:boolean;aiTriage?:boolean};
const sources:Record<Source,string>={META_VERIFIED:"Meta Ads · verified",META_PROBABLE:"Meta Ads · reported/matched",GOOGLE_PROBABLE:"Google Ads · probable",OTHER_UNKNOWN:"Other / unknown"};
const intents:Record<Intent,string>={ENQUIRY:"Potential enquiry",NON_LEAD:"Non-lead",REVIEW:"Needs review"};
const resolutions:Record<VisibleResolution,string>={PENDING:"Unreviewed",ACCEPTED:"In CRM"};
const isOutbound=(row:Row)=>row.source==="OTHER_UNKNOWN"&&row.evidence==="Outbound WhatsApp message (source unknown)";
const defaultSource=(row:Row):LeadSource=>row.source.startsWith("META")?"META_LEADS":row.source==="GOOGLE_PROBABLE"?"GOOGLE_ADS":isOutbound(row)?"COLD_MESSAGE":"WHATSAPP_OTHER";
const fmt=(value:string)=>new Date(value).toLocaleString("en-IN",{dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Kolkata"});
const PAGE=24;
export default function WhatsAppIntakePage(){
 const {session,request}=useAuth();
 const canRead=!!session?.identity.permissions.includes("leads.read");
 const canReview=!!session?.identity.permissions.includes("leads.create")&&!session?.identity.roles.some(r=>r==="ADMIN"||r==="SUPER_ADMIN");
 const [result,setResult]=useState<Result|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState(""),[busy,setBusy]=useState("");
 const [source,setSource]=useState<Source|"">(""),[resolution,setResolution]=useState<VisibleResolution|"">("PENDING"),[intent,setIntent]=useState<Intent|"">(""),[offset,setOffset]=useState(0);
 const [decisions,setDecisions]=useState<Record<string,LeadSource>>({});
 const activeRequest=useRef<AbortController|null>(null), reviewing=useRef(false);
 const load=useCallback(async(background=false)=>{
  if(!canRead||reviewing.current)return;
  activeRequest.current?.abort();
  const controller=new AbortController();activeRequest.current=controller;
  if(!background){setLoading(true);setError("");}
  try{
   const q=new URLSearchParams({limit:String(PAGE),offset:String(offset)});if(source)q.set("source",source);if(resolution)q.set("resolution",resolution);if(intent)q.set("intent",intent);
   const fresh=await request<Result>("/leads/whatsapp-intake?"+q,{signal:controller.signal});
   if(controller.signal.aborted)return;
   setResult(fresh);
   if(offset&&fresh.total<=offset)setOffset(Math.max(0,Math.floor((fresh.total-1)/PAGE)*PAGE));
  }catch(e){if(!controller.signal.aborted&&!background)setError(e instanceof ApiError?e.message:"Couldn't load WhatsApp intake.");}
  finally{if(activeRequest.current===controller)setLoading(false);}
 },[request,canRead,source,resolution,intent,offset]);
 useEffect(()=>{
  void load();
  const refresh=()=>{if(document.visibilityState==="visible")void load(true);};
  const timer=window.setInterval(refresh,10_000);
  window.addEventListener("focus",refresh);document.addEventListener("visibilitychange",refresh);
  return()=>{window.clearInterval(timer);window.removeEventListener("focus",refresh);document.removeEventListener("visibilitychange",refresh);activeRequest.current?.abort();};
 },[load]);
 async function review(row:Row,action:"accept"|"dismiss"){
  if(reviewing.current)return;
  reviewing.current=true;activeRequest.current?.abort();setBusy(row.id);setError("");
  try{
   await request("/leads/whatsapp-intake",{method:"POST",body:{id:row.id,version:row.version,action,...(action==="accept"?{source:decisions[row.id]??defaultSource(row)}:{})}});
   // Remove the card immediately, regardless of subsequent network latency.
   setResult(old=>old?{...old,items:old.items.filter(item=>item.id!==row.id),total:Math.max(0,old.total-1)}:old);
  }catch(e){if(!(e instanceof ApiError&&e.status===409))setError(e instanceof ApiError?e.message:"Review failed. Refresh before trying again.");}
  finally{reviewing.current=false;setBusy("");await load();}
 }
 if(!canRead)return session?<div className="p-6">You don't have permission to view lead intake.</div>:null;
 const displayed=(result?.items??[]).filter(row=>(row.resolution==="PENDING"||row.resolution==="ACCEPTED")&&(!resolution||row.resolution===resolution)&&(!source||row.source===source)&&(!intent||row.intent===intent));
 const count=(fn:(row:Result["counts"][number])=>boolean)=>(result?.counts??[]).filter(fn).reduce((n,row)=>n+row._count._all,0);
 return <div className="space-y-4 p-1 pb-6">
  <SalesWorkspaceNav/>
  <div className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-purple-400/20 bg-white/[.025] p-5">
   <div className="min-w-0"><Link href="/app/leads" className="inline-flex items-center gap-1 text-xs text-purple-300"><ArrowLeft size={14}/> Leads CRM</Link><h1 className="mt-2 flex items-center gap-2 text-2xl font-semibold"><MessageCircle size={25} className="text-emerald-300"/> WhatsApp intake</h1><p className="mt-1 max-w-3xl text-sm text-white/60">{result?.aiTriage?"Meta leads enter CRM automatically. AI clarifies unknown enquiries; unresolved, probable Google and team-initiated cold prospects stay for review. Dismissed and existing contacts are excluded.":"Meta referrals and matched ad starters enter CRM automatically. New unknown conversations and probable Google leads need review. Dismissed and existing contacts are excluded."}</p></div>
   <button className="btn-secondary" onClick={()=>void load()} disabled={loading||!!busy}><RefreshCw size={15}/> Refresh</button>
  </div>
  <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
   {[{label:"Meta Ads",value:count(x=>x.source.startsWith("META")&&x.resolution!=="EXISTING"&&x.resolution!=="DISMISSED"),icon:ShieldCheck,tone:"text-blue-300"},{label:"Probable Google",value:count(x=>x.source==="GOOGLE_PROBABLE"&&x.resolution!=="EXISTING"&&x.resolution!=="DISMISSED"),icon:CheckCircle2,tone:"text-emerald-300"},{label:"Needs review",value:count(x=>x.resolution==="PENDING"),icon:AlertTriangle,tone:"text-amber-300"},{label:"Accepted in CRM",value:count(x=>x.resolution==="ACCEPTED"),icon:CheckCircle2,tone:"text-purple-300"}].map(({label,value,icon:Icon,tone})=><section key={label} className="min-w-0 rounded-xl border border-white/10 bg-white/[.035] p-4"><div className="flex items-center gap-2 text-xs text-white/65"><Icon className={tone} size={16}/>{label}</div><strong className="mt-1 block text-3xl font-semibold">{result?value:"—"}</strong></section>)}
  </div>
  <section className="rounded-xl border border-white/10 bg-white/[.025] p-3 sm:p-4">
   <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">WhatsApp conversations</h2><span className="rounded-full border border-purple-400/25 px-3 py-1 text-xs text-purple-200">{result?.automatic?"Meta auto-import active":"Review-first mode"}</span>{result?.aiTriage&&<span className="rounded-full border border-emerald-400/25 px-3 py-1 text-xs text-emerald-200">AI triage active</span>}</div>
   <div className="grid gap-2 sm:grid-cols-3">
    <select className="field" aria-label="Attribution source" disabled={!!busy} value={source} onChange={e=>{setSource(e.target.value as Source|"");setOffset(0);}}><option value="">All sources</option>{Object.entries(sources).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select>
    <select className="field" aria-label="Intake resolution" disabled={!!busy} value={resolution} onChange={e=>{setResolution(e.target.value as VisibleResolution|"");setOffset(0);}}><option value="">All resolutions</option>{Object.entries(resolutions).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select>
    <select className="field" aria-label="Message intent" disabled={!!busy} value={intent} onChange={e=>{setIntent(e.target.value as Intent|"");setOffset(0);}}><option value="">All intent</option>{Object.entries(intents).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select>
   </div>
   {error&&<p role="alert" className="mt-3 rounded-lg bg-red-500/10 p-3 text-sm text-red-200">{error}</p>}
   {loading&&!result?<p className="py-10 text-center text-sm text-white/60">Loading intake…</p>:!displayed.length?<p className="py-10 text-center text-sm text-white/60">No matching conversations yet. New WhatsApp conversations requiring review will appear here.</p>:<div className="mt-3 grid grid-cols-1 gap-3 xl:grid-cols-2">{displayed.map(row=><article key={row.id} className="min-w-0 rounded-xl border border-white/10 bg-black/15 p-4">
     <div className="flex flex-wrap items-start justify-between gap-2"><div><p className="font-semibold">+{row.normalizedPhone}</p><p className="text-xs text-white/50">{fmt(row.lastSeenAt)} IST</p></div><span className={`rounded-full px-2 py-1 text-xs ${row.source.startsWith("META")?"bg-blue-500/15 text-blue-200":row.source==="GOOGLE_PROBABLE"?"bg-emerald-500/15 text-emerald-200":"bg-white/10 text-white/70"}`}>{isOutbound(row)?"Cold Message · outbound":sources[row.source]}</span></div>
     <div className="mt-3 flex flex-wrap gap-2 text-xs"><span className="rounded border border-white/10 px-2 py-1">{row.resolution==="ACCEPTED"?"Unqualified lead":intents[row.intent]}</span><span className="rounded border border-white/10 px-2 py-1">{row.resolution==="ACCEPTED"?"In CRM":"Unreviewed"}</span>{row.method==="AI"&&<span className="rounded bg-purple-500/10 px-2 py-1 text-purple-200">AI classified</span>}{row.triageState==="AWAIT_INTENT"||row.triageState==="AWAIT_DETAIL"?<span className="rounded bg-blue-500/10 px-2 py-1 text-blue-200">Clarifying · {row.triageTurns??0}/3</span>:row.triageState==="AWAIT_SOURCE"?<span className="rounded bg-blue-500/10 px-2 py-1 text-blue-200">Awaiting source</span>:row.triageState==="HANDOFF"?<span className="rounded bg-amber-500/10 px-2 py-1 text-amber-200">Team review</span>:null}</div>
     <p className="mt-3 break-words text-sm text-white/85">{row.preview||(isOutbound(row)?"Your team started this conversation. Confirm whether it is a cold prospect.":"No message text supplied with this event.")}</p><p className="mt-2 text-xs text-white/50">{row.reason}{row.evidence?` · ${row.evidence}`:""}</p>{row.adId&&<p className="mt-1 break-all text-xs text-blue-200/75">Ad ID: {row.adId}{row.campaignId?` · Campaign: ${row.campaignId}`:""}</p>}
     {row.resolution==="PENDING"&&canReview&&<div className="mt-3 grid grid-cols-2 gap-2 border-t border-white/10 pt-3 sm:flex sm:flex-wrap sm:items-center"><select className="field col-span-2 w-full sm:min-w-[180px] sm:flex-1" aria-label={`CRM source for ${row.normalizedPhone}`} value={decisions[row.id]??defaultSource(row)} onChange={e=>setDecisions(old=>({...old,[row.id]:e.target.value as LeadSource}))}><option value="META_LEADS">Meta Leads</option><option value="GOOGLE_ADS">Google Ads</option><option value="WHATSAPP_OTHER">Other WhatsApp</option><option value="REFERRAL">Referral</option><option value="COLD_CALL">Cold Call</option><option value="COLD_MESSAGE">Cold Message</option></select><button className="btn-secondary" disabled={!!busy} onClick={()=>void review(row,"dismiss")}>Not a lead</button><button className="btn-primary" disabled={!!busy} onClick={()=>void review(row,"accept")}>Add to CRM</button></div>}
     {row.leadId&&<Link className="mt-3 inline-block text-sm text-purple-300" href={"/app/leads?focus="+row.leadId}>Open CRM lead</Link>}
    </article>)}</div>}
   {!!result&&result.total>0&&<div className="mt-4 flex items-center justify-between gap-2 text-sm text-white/60"><span>{offset+1} – {Math.min(result.total,offset+PAGE)} of {result.total}</span><div className="flex gap-2"><button className="btn-secondary" aria-label="Previous page" disabled={!offset||loading} onClick={()=>setOffset(n=>Math.max(0,n-PAGE))}><ChevronLeft size={16}/></button><button className="btn-secondary" aria-label="Next page" disabled={offset+PAGE>=result.total||loading} onClick={()=>setOffset(n=>n+PAGE)}><ChevronRight size={16}/></button></div></div>}
  </section>
 </div>;
}
