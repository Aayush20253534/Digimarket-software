"use client";

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Download, MapPin, PhoneCall, Plus, RefreshCw, Trash2, Users, Clock3, Check, TrendingUp } from "lucide-react";
import Link from "next/link";
import {leadCycles,cycleLabel,normalizeBusinessType,type LeadTemperature} from "@digimarket/contracts";
import { useAuth } from "@/components/auth-provider";
import { BusinessTypeFields } from "@/components/business-type-picker";
import { DirectoryModal } from "@/components/directory-modal";
import { SalesWorkspaceNav } from "@/components/sales-workspace-nav";
import { ApiError } from "@/lib/api";
import { Card, FormField, Notice, PageHeader, Spinner, StatusBadge } from "@/components/ui";

type Stage="PENDING"|"YET_TO_CALL"|"AWAITING_REPLY"|"CALL_NOT_PICKING"|"CALL_BUSY"|"FOLLOW_UP"|"MEETING_PROCESS"|"DECISION_PENDING"|"AGREEMENT_PENDING"|"APPROVED"|"REJECTED"|"EXPIRED"|"DORMANT";
const stages:Stage[]=["PENDING","YET_TO_CALL","AWAITING_REPLY","CALL_NOT_PICKING","CALL_BUSY","FOLLOW_UP","MEETING_PROCESS","DECISION_PENDING","AGREEMENT_PENDING","APPROVED","REJECTED","EXPIRED","DORMANT"];
const stageLabel=(s:Stage)=>s==="DORMANT"?"DORMANT LEADS":s.replaceAll("_"," ");
const temperatures:LeadTemperature[]=["UNCLASSIFIED","HOT","WARM","COLD"];
const temperatureLabels:Record<LeadTemperature,string>={UNCLASSIFIED:"Unclassified",HOT:"Hot",WARM:"Warm",COLD:"Cold"};
type Lead={id:string;businessName:string;contactName:string|null;phone:string|null;businessType:string|null;businessSubtype?:string|null;
 location:string|null;googleMapsUrl:string|null;websiteUrl:string|null;instagramUrl:string|null;source:string|null;
 status:Stage;temperature?:LeadTemperature;stageNote?:string;createdById:string;nextFollowUpAt:string|null;meetingAt:string|null;
 version:number;createdAt:string;canEdit?:boolean};
type Activity={id:string;kind:string;note:string|null;createdAt:string;actor:{displayName:string}};
type Detail=Lead&{activities:Activity[];canEdit:boolean;canExpire?:boolean;linkedClientId?:string|null};
type Page={items:Lead[];nextCursor:string|null;total:number};
type Metrics={awaitingReply?:number;expired?:number;dormant?:number;callNotPicking:number;callBusy:number;total:number;pending:number;yetToCall:number;meetingProcess:number;decisionPending:number;agreementPending:number;followUp:number;approved:number;rejected:number;converted:number;conversionRatePercent:number};
type LeadOverviewAnalytics={trends:{daily:{name:string;count:number}[]};sources:{name:string;total:number}[]};
type LeadSource="COLD_CALL"|"COLD_MESSAGE"|"META_LEADS"|"REFERRAL"|"GOOGLE_ADS"|"WHATSAPP_OTHER";
const leadSources:{value:LeadSource;label:string}[]=[{value:"COLD_CALL",label:"Cold Call"},{value:"COLD_MESSAGE",label:"Cold Message"},{value:"META_LEADS",label:"Meta Leads"},{value:"REFERRAL",label:"Referral"},{value:"GOOGLE_ADS",label:"Google Ads"},{value:"WHATSAPP_OTHER",label:"Other WhatsApp"}];
const sourceLabel=(value:string|null)=>value==="META_LEADS"||value==="WHATSAPP"?"Meta Leads":value==="COLD_CALL"||!value?"Cold Call":value==="COLD_MESSAGE"?"Cold Message":value==="REFERRAL"?"Referral":value==="GOOGLE_ADS"?"Google Ads":value==="WHATSAPP_OTHER"?"Other WhatsApp":value;
const draftKey=(id:string)=>"amplifyworld:lead-stage-note:"+id;
const callHref=(value:string)=>"tel:"+(value.trim().startsWith("+")?"+":"")+value.replace(/\D/g,"");
type NewLead={phone:string;source:LeadSource};
const blank:NewLead={phone:"",source:"COLD_CALL"};
type SortKey="businessName"|"contactName"|"status"|"createdAt";
const sortKeys:SortKey[]=["businessName","contactName","status","createdAt"];
const leadPreferencesKey=(userId:string)=>"amplifyworld:leads:preferences:"+userId;
const errText=(e:unknown)=>e instanceof ApiError?e.message:"Lead request failed.";
function fmt(date:string|null){return date?new Date(date).toLocaleString("en-IN",{dateStyle:"medium",timeStyle:"short"}):"Not set";}
export function LeadRegister({decisionPendingOnly=false}:{decisionPendingOnly?:boolean}){
 const {session,request}=useAuth();
 const canRead=!!session?.identity.permissions.includes("leads.read");
 const isAdmin=!!session?.identity.roles.some(role=>role==="ADMIN"||role==="SUPER_ADMIN");
 const canDelete=!!session?.identity.roles.some(role=>role==="ADMIN"||role==="SUPER_ADMIN"||role==="FOUNDER");
 const canCreate=!decisionPendingOnly&&!isAdmin&&!!session?.identity.permissions.includes("leads.create");
 const canBulk=!decisionPendingOnly&&!isAdmin&&!!session?.identity.permissions.includes("leads.bulk");
 const [items,setItems]=useState<Lead[]>([]);
 const [checkedLeads,setCheckedLeads]=useState<Record<string,number>>({});
 const selectedCount=Object.keys(checkedLeads).length;
 const selectLead=(lead:Lead,checked:boolean)=>setCheckedLeads(previous=>{
   const next={...previous};
   if(checked&&Object.keys(next).length<100)next[lead.id]=lead.version;
   else if(!checked)delete next[lead.id];
   return next;
 });
 const [totalLeads,setTotalLeads]=useState<number|null>(null);
 const [metrics,setMetrics]=useState<Metrics|null>(null);
 const [analytics,setAnalytics]=useState<{key:string;data:LeadOverviewAnalytics}|null>(null);
 const [analyticsVersion,setAnalyticsVersion]=useState(0);
 const [nextCursor,setNextCursor]=useState<string|null>(null);
 const [legacySort,setLegacySort]=useState(false);
 const [cursor,setCursor]=useState<string|null>(null);
 const [cycles,setCycles]=useState(()=>leadCycles());
 const [cycleChoice,setCycleChoice]=useState(decisionPendingOnly?"total":"current");
 const cycleKey=decisionPendingOnly||cycleChoice==="total"?"":cycleChoice==="current"?(cycles[0]?.key??""):cycleChoice;
 const cycleQuery=cycleKey?"?"+new URLSearchParams({cycle:cycleKey}):"";
 useEffect(()=>{const refresh=()=>setCycles(previous=>{const next=leadCycles();return previous[0]?.key===next[0]?.key?previous:next;});const timer=window.setInterval(refresh,60_000);window.addEventListener("focus",refresh);return()=>{window.clearInterval(timer);window.removeEventListener("focus",refresh);};},[]);
 useEffect(()=>{
   setAnalytics(null);
   const period=cycles.find(c=>c.key===cycleKey);
   if(!period||!session?.identity.permissions.includes("reports.business.read")||!canRead)return;
   let live=true;
   void request<LeadOverviewAnalytics>("/reports/leads?"+new URLSearchParams({from:period.from,to:period.to,page:"1",limit:"1"}),{cache:"prefer"})
     .then(data=>{if(live&&Array.isArray(data?.trends?.daily)&&Array.isArray(data?.sources))setAnalytics({key:cycleKey,data});}).catch(()=>{});
   return()=>{live=false;};
 },[cycleKey,cycles,canRead,request,session?.identity.permissions,analyticsVersion]);
 const [selectedStage,setStage]=useState("");
 const stage=decisionPendingOnly?"DECISION_PENDING":selectedStage;
 const [sourceFilter,setSourceFilter]=useState<""|LeadSource>("");
 const [temperatureFilter,setTemperatureFilter]=useState<""|LeadTemperature>("");
 const [search,setSearch]=useState("");
 const [debouncedSearch,setDebouncedSearch]=useState("");
 useEffect(()=>{const timer=window.setTimeout(()=>setDebouncedSearch(search),200);return()=>window.clearTimeout(timer);},[search]);
 const [history,setHistory]=useState<string[]>([]);
 const [sortBy,setSortBy]=useState<SortKey>("createdAt"),[descending,setDescending]=useState(false);
 const [preferencesReady,setPreferencesReady]=useState(false);
 const loadSequence=useRef(0);
 const [loading,setLoading]=useState(true);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 const [message,setMessage]=useState("");
 const [created,setCreated]=useState<NewLead>(blank);
 const [creating,setCreating]=useState(false);
 const [selected,setSelected]=useState<Detail|null>(null);
 const [editStage,setEditStage]=useState<Stage>("PENDING");
 const [followUpOn,setFollowUpOn]=useState("");
 const [meetingOn,setMeetingOn]=useState("");
 const [meetingTime,setMeetingTime]=useState("");
 const [editSource,setEditSource]=useState<LeadSource>("COLD_CALL");
 const [editTemperature,setEditTemperature]=useState<LeadTemperature>("UNCLASSIFIED");
 const [stageNote,setStageNote]=useState("");
 const [noteSaveState,setNoteSaveState]=useState<"idle"|"saving"|"saved"|"error">("idle");
 const noteWriteQueue=useRef<Promise<unknown>>(Promise.resolve());
 const latestStageNote=useRef("");
 const activeLeadId=useRef<string|null>(null);
 const [note,setNote]=useState("");
 const [updating,setUpdating]=useState({businessName:"",contactName:"",businessType:"",businessSubtype:"",location:"",googleMapsUrl:""});
 // Persist only display preferences, never lead details or auth credentials.
 useEffect(()=>{
   const userId=session?.identity.userId;
   if(!canRead||!userId){setPreferencesReady(false);return;}
   setPreferencesReady(false);
   try{
     const stored=window.localStorage.getItem(leadPreferencesKey(userId)+(decisionPendingOnly?":decision-pending":""));
     if(stored){
       const value:unknown=JSON.parse(stored);
       if(value&&typeof value==="object"){
         const pref=value as Record<string,unknown>;
         if(!decisionPendingOnly&&(pref.stage===""||stages.includes(pref.stage as Stage)))setStage(pref.stage as string);
         if(pref.sourceFilter===""||pref.sourceFilter==="COLD_CALL"||pref.sourceFilter==="COLD_MESSAGE"||pref.sourceFilter==="META_LEADS"||pref.sourceFilter==="REFERRAL"||pref.sourceFilter==="GOOGLE_ADS"||pref.sourceFilter==="WHATSAPP_OTHER")
           setSourceFilter(pref.sourceFilter as ""|LeadSource);
         setTemperatureFilter(temperatures.includes(pref.temperatureFilter as LeadTemperature)?pref.temperatureFilter as LeadTemperature:"");
         if(typeof pref.search==="string")setSearch(pref.search.slice(0,100));
         if(sortKeys.includes(pref.sortBy as SortKey))setSortBy(pref.sortBy as SortKey);
         if(typeof pref.descending==="boolean")setDescending(pref.descending);
       }
     }
   }catch{/* Browser storage might be unavailable or cleared. */}
   setCursor(null);setHistory([]);setTotalLeads(null);setPreferencesReady(true);
 },[canRead,session?.identity.userId,decisionPendingOnly]);
 useEffect(()=>{
   if(!preferencesReady||!session?.identity.userId)return;
   try{window.localStorage.setItem(leadPreferencesKey(session.identity.userId)+(decisionPendingOnly?":decision-pending":""),
     JSON.stringify({stage,sourceFilter,temperatureFilter,search,sortBy,descending}));}
   catch{/* Optional view preferences. */}
 },[preferencesReady,session?.identity.userId,stage,sourceFilter,temperatureFilter,search,sortBy,descending,decisionPendingOnly]);
 useEffect(()=>{setCheckedLeads({});},[stage,sourceFilter,temperatureFilter,search,sortBy,descending,session?.identity.userId]);
 const changeCycle=(choice:string)=>{if(choice===cycleChoice)return;loadSequence.current++;setCycleChoice(choice);setCursor(null);setHistory([]);setTotalLeads(null);setItems([]);setMetrics(null);setNextCursor(null);setCheckedLeads({});setStage("");setLoading(true);};
 useEffect(()=>{setCursor(null);setHistory([]);setCheckedLeads({});},[cycleKey]);
 const load=useCallback(async(force=true)=>{
   if(force)setAnalyticsVersion(v=>v+1);
   if(!canRead){setLoading(false);return;}
   if(!preferencesReady)return;
   const sequence=++loadSequence.current;
   setLoading(true);
   try{
     const q=new URLSearchParams({limit:"10",sort:sortBy,direction:descending?"desc":"asc"});
     if(cycleKey)q.set("cycle",cycleKey);
     if(temperatureFilter)q.set("temperature",temperatureFilter);
     if(stage)q.set("stage",stage);if(sourceFilter)q.set("source",sourceFilter);if(debouncedSearch.trim())q.set("q",debouncedSearch.trim());
     if(cursor)q.set("cursor",cursor);
     let result:Page;
     try{result=await request<Page>("/leads?"+q,{cache:force?"reload":"prefer"});setLegacySort(false);}
     catch(e){
      if(!(e instanceof ApiError)||e.status!==422)throw e;
      q.delete("sort");q.delete("direction");
      result=await request<Page>("/leads?"+q,{cache:force?"reload":"prefer"});setLegacySort(true);
     }
     if(sequence!==loadSequence.current)return;
     setItems(result.items);setNextCursor(result.nextCursor);setTotalLeads(result.total);setError("");
     if(!decisionPendingOnly)void request<Metrics>("/leads/metrics"+cycleQuery,{cache:force?"reload":"prefer"}).then(result=>{
       if(sequence===loadSequence.current)setMetrics(result);
     }).catch(()=>{});
   }catch(e){if(sequence===loadSequence.current)setError(errText(e));}
   finally{if(sequence===loadSequence.current)setLoading(false);}
 },[canRead,preferencesReady,request,stage,sourceFilter,temperatureFilter,debouncedSearch,cursor,sortBy,descending,cycleKey,cycleQuery,decisionPendingOnly]);
 useEffect(()=>{void load(false);},[load]);
 const focusedRef=useRef(false);
 const mobileScrollLeadId=useRef<string|null>(null);
 const leadDetailsRef=useRef<HTMLDivElement>(null);
 const open=async(id:string, scrollOnMobile=false)=>{
   setError("");try{
     const detail=await request<Detail>("/leads/"+id);
     activeLeadId.current=id;
     mobileScrollLeadId.current=scrollOnMobile?id:null;
     setSelected(detail);setEditTemperature(detail.temperature??"UNCLASSIFIED");setEditStage(detail.status);setFollowUpOn(detail.nextFollowUpAt?.slice(0,10)??"");
     const savedMeeting=detail.meetingAt?new Date(new Date(detail.meetingAt).getTime()+330*60_000).toISOString().slice(0,16):"";
     setMeetingOn(savedMeeting.slice(0,10));setMeetingTime(savedMeeting.slice(11,16));setEditSource(detail.source==="META_LEADS"||detail.source==="WHATSAPP"?"META_LEADS":detail.source==="REFERRAL"?"REFERRAL":detail.source==="GOOGLE_ADS"?"GOOGLE_ADS":detail.source==="WHATSAPP_OTHER"?"WHATSAPP_OTHER":detail.source==="COLD_MESSAGE"?"COLD_MESSAGE":"COLD_CALL");
     let draft:string|null=null;try{draft=window.localStorage.getItem(draftKey(id));}catch{ /* Browser storage may be unavailable. */ }
     latestStageNote.current=draft??detail.stageNote??"";
     setNote("");setStageNote(latestStageNote.current);setNoteSaveState(draft===null?"idle":"saving");
     const industry=normalizeBusinessType(detail.businessType,detail.businessSubtype??undefined);
     setUpdating({businessName:detail.businessName.startsWith("Lead ")? "":detail.businessName,
       contactName:detail.contactName??"",businessType:industry.businessType??"",businessSubtype:industry.businessSubtype??"",location:detail.location??"",googleMapsUrl:detail.googleMapsUrl??""});
   }catch(e){setError(errText(e));}
 };
 useEffect(()=>{
  if(!selected||mobileScrollLeadId.current!==selected.id)return;
  mobileScrollLeadId.current=null;
  if(window.innerWidth>=768)return;
  // On phones, the editor follows the register. Scroll to the name without showing the keyboard.
  const target=leadDetailsRef.current?.querySelector<HTMLInputElement>("#edit-contactName")??leadDetailsRef.current;
  target?.scrollIntoView({
    behavior:window.matchMedia("(prefers-reduced-motion: reduce)").matches?"auto":"smooth",
    block:"start",
  });
 },[selected]);
 useEffect(()=>{
  if(!selected?.canEdit||isAdmin||stageNote===(selected.stageNote??""))return;
  const leadId=selected.id,noteText=stageNote;
  const timer=window.setTimeout(()=>{
   if(activeLeadId.current===leadId)setNoteSaveState("saving");
   const write=noteWriteQueue.current.catch(()=>{}).then(()=>
     request<Lead>("/leads/"+leadId+"/stage-note",{method:"PUT",body:{note:noteText}}));
   noteWriteQueue.current=write;
   void write.then(saved=>{
     setSelected(current=>current?.id===leadId?{...current,stageNote:saved.stageNote??""}:current);
     setItems(current=>current.map(x=>x.id===leadId?{...x,stageNote:saved.stageNote??""}:x));
     if(activeLeadId.current===leadId&&latestStageNote.current===noteText){
       try{if(window.localStorage.getItem(draftKey(leadId))===noteText)window.localStorage.removeItem(draftKey(leadId));}catch{ /* Browser storage may be unavailable. */ }
       setNoteSaveState("saved");
     }
   }).catch(e=>{
     if(activeLeadId.current===leadId){setNoteSaveState("error");setError(errText(e));}
   });
  },800);
  return ()=>window.clearTimeout(timer);
 },[selected?.id,selected?.canEdit,selected?.stageNote,stageNote,isAdmin,request]);
 useEffect(()=>{
  if(decisionPendingOnly||focusedRef.current||!canRead)return;
  const id=new URLSearchParams(window.location.search).get("focus");
  if(!id||!/^[0-9a-f-]{36}$/i.test(id))return;
  focusedRef.current=true;void open(id);
 },[canRead,decisionPendingOnly]);
 async function create(e:FormEvent){
   e.preventDefault();setBusy(true);setError("");setMessage("");
   try{
     const data=await request<Lead>("/leads",{method:"POST",body:created});
     setCreated(blank);setCreating(false);setMessage("Lead added to "+stageLabel(data.status)+" as "+sourceLabel(created.source)+".");
     if(cycleChoice!=="current"&&cycleChoice!=="total")changeCycle("current");else{setCursor(null);await load();}await open(data.id);
   }catch(e){setError(errText(e));}finally{setBusy(false);}
 }
 async function edit(e:FormEvent){
   e.preventDefault();if(!selected)return;
   if(editStage==="FOLLOW_UP"&&!followUpOn){setError("Select a follow-up date before saving.");return;}
   if(editStage==="MEETING_PROCESS"&&(!meetingOn||!meetingTime)){
     setError("Select both a meeting date and time before saving.");return;
   }
   setBusy(true);setError("");
   try{
     await noteWriteQueue.current;
     await request("/leads/"+selected.id,{method:"PUT",body:{...updating,source:editSource,status:editStage,
       ...(editTemperature!==(selected.temperature??"UNCLASSIFIED")?{temperature:editTemperature}:{}),
       followUpOn:editStage==="FOLLOW_UP"?followUpOn:null,
       meetingOn:editStage==="MEETING_PROCESS"?meetingOn:null,
       meetingTime:editStage==="MEETING_PROCESS"?meetingTime:null,
       stageNote,version:selected.version}});
     try{window.localStorage.removeItem(draftKey(selected.id));}catch{ /* Browser storage may be unavailable. */ }
     setMessage(editStage==="APPROVED"?"Lead approved and automatically added to Clients.":editStage==="REJECTED"?"Lead marked Rejected.":editStage==="EXPIRED"?"Lead moved to Expired. Original conversion preserved.":editStage==="DORMANT"?"Lead moved to Dormant Leads. You can reactivate it later.":"Shared lead and status note saved.");if(decisionPendingOnly&&editStage!=="DECISION_PENDING"){
       activeLeadId.current=null;setSelected(null);setCheckedLeads({});
       if(cursor){setCursor(null);setHistory([]);}else await load();
     }else{await open(selected.id);await load();}
   }catch(e){setError(errText(e));}finally{setBusy(false);}
 }
 async function deleteLead(){
   if(!selected||!canDelete)return;
   if(!window.confirm("Permanently delete this lead from the database? Its lead notes and activity will be removed. Converted client records are preserved. This cannot be undone."))return;
   setBusy(true);setError("");setMessage("");
   try{
     await request("/leads/"+selected.id,{method:"DELETE",body:{version:selected.version}});
     activeLeadId.current=null;setSelected(null);setCheckedLeads({});setCursor(null);setHistory([]);
     setMessage("Lead permanently deleted from the database. Linked clients are preserved.");
     if(!cursor)await load();
   }catch(e){setError(errText(e));}finally{setBusy(false);}
 }
 async function deleteSelectedLeads(){
   if(!canDelete||!selectedCount||busy||loading)return;
   const leads=Object.entries(checkedLeads).map(([id,version])=>({id,version}));
   if(!window.confirm("Permanently delete "+leads.length+" selected leads, including selections on other pages? Their notes and activity will be removed. Linked clients will be preserved. This cannot be undone."))return;
   setBusy(true);setError("");setMessage("");
   try{
     await noteWriteQueue.current;
     const result=await request<{deletedCount:number}>("/leads/bulk-delete",{method:"POST",body:{leads}});
     if(selected&&checkedLeads[selected.id]){activeLeadId.current=null;setSelected(null);}
     setCheckedLeads({});
     for(const lead of leads){try{window.localStorage.removeItem(draftKey(lead.id));}catch{/* Optional local drafts. */}}
     setMessage(result.deletedCount+" leads permanently deleted. Linked clients preserved.");
     // Never reload a cursor that was part of the deleted selection.
     if(cursor){setCursor(null);setHistory([]);}else await load();
   }catch(e){setCheckedLeads({});await load();setError(errText(e));}
   finally{setBusy(false);}
 }
 async function saveNote(e:FormEvent){
   e.preventDefault();if(!selected)return;setBusy(true);setError("");
   try{
     await request("/leads/"+selected.id+"/notes",{method:"POST",body:{note}});
     setMessage("Activity note added.");await open(selected.id);
   }catch(e){setError(errText(e));}finally{setBusy(false);}
 }
 async function download(){
   setBusy(true);setError("");
   try{
     const result=await request<{filename:string;csv:string}>("/leads/export"+cycleQuery);
     const u=URL.createObjectURL(new Blob([result.csv],{type:"text/csv;charset=utf-8"}));
     const a=document.createElement("a");a.href=u;a.download=result.filename;a.click();URL.revokeObjectURL(u);
     setMessage("Selected cycle CSV exported and recorded in audit history.");
   }catch(e){setError(errText(e));}finally{setBusy(false);}
 }
 const leadsPage=history.length+1;
 const leadsPageCount=totalLeads===null?null:Math.max(1,Math.ceil(totalLeads/10));
 const leadsRangeStart=totalLeads===null||totalLeads===0?0:(leadsPage-1)*10+1;
 const leadsRangeEnd=totalLeads===null?0:Math.min((leadsPage-1)*10+items.length,totalLeads);
 const sorted=useMemo(()=>legacySort?[...items].sort((a,b)=>{
  const delta=String(a[sortBy]??"").localeCompare(String(b[sortBy]??""),undefined,{numeric:true,sensitivity:"base"});
  return descending?-delta:delta;
 }):items,[items,sortBy,descending,legacySort]);
 if(!session)return <Spinner label="Checking CRM access…"/>;
 if(!canRead)return <><PageHeader title="Leads access denied"/><Notice kind="error">Your account cannot view shared leads.</Notice></>;
 return <div data-aw-module="leads" className="aw-module-root space-y-4">
   <PageHeader title={decisionPendingOnly?"Decision Pending":"Leads overview"}
     description={decisionPendingOnly?"All currently pending decisions across every acquisition cycle.":undefined}
     actions={<section aria-label="Lead business cycle" className="aw-reference-lead-actions flex flex-wrap items-center gap-2">
       {decisionPendingOnly?<span className="aw-module-pill">All time · All cycles</span>:<>
       <button type="button" className={cycleChoice==="total"?"btn-primary":"btn-secondary"} aria-pressed={cycleChoice==="total"} disabled={busy} onClick={()=>{if(cycleChoice!=="total")changeCycle("total");}}>Total</button>
       <select className="field" aria-label="Lead cycle" title="Business cycle" value={cycleChoice==="total"?"total":cycleChoice==="current"?(cycles[0]?.key??"total"):cycleChoice} disabled={busy} onChange={e=>changeCycle(e.target.value===cycles[0]?.key?"current":e.target.value)}>
         <option value="total">All cycles</option>{cycles.map((c,i)=><option key={c.key} value={c.key}>{cycleLabel(c.key)} · {i===0?"Current":"Completed"}</option>)}
       </select></>}
       {canCreate&&<button className="btn-primary" type="button" onClick={()=>setCreating(x=>!x)} aria-expanded={creating}>
        <Plus className="h-4 w-4"/>{creating?"Hide lead form":"Add lead"}</button>}
       {canBulk&&<button className="btn-secondary" type="button" disabled={busy} onClick={()=>void download()}><Download className="h-4 w-4"/>Export</button>}
       <button className="btn-secondary" type="button" onClick={()=>void load()}><RefreshCw className="h-4 w-4"/>Refresh</button>
     </section>}/>
   <SalesWorkspaceNav/>
   {metrics&&<section aria-label="CRM overview metrics" className="aw-crm-quick-metrics grid grid-cols-2 gap-3 sm:grid-cols-4">
      {([{label:"Total leads",value:metrics.total,filter:"",Icon:Users,tone:"#5a9eff"},
        {label:"Follow-ups",value:metrics.followUp,filter:"FOLLOW_UP",Icon:Clock3,tone:"#f5b555"},
        {label:"Converted",value:metrics.converted,filter:null,Icon:Check,tone:"#49d7a8"},
        {label:"Conversion rate",value:metrics.conversionRatePercent+"%",filter:null,Icon:TrendingUp,tone:"#51c9d7"}] as const).map(({label,value,filter,Icon,tone})=>{
        const content=<><span className="aw-reference-kpi-icon" style={{"--kpi-tone":tone} as React.CSSProperties}><Icon size={19} aria-hidden="true"/></span><div className="aw-reference-kpi-copy"><p>{label}</p><p className="mt-1">{value}</p></div></>;
        return filter===null?<div className="aw-v3-pipeline-metric" key={label}>{content}</div>:<button className="aw-v3-pipeline-metric" type="button" key={label} aria-pressed={stage===filter} onClick={()=>{setStage(filter);setTotalLeads(null);setCursor(null);setHistory([]);}}>{content}</button>;
      })}
   </section>}
   {metrics&&analytics?.key===cycleKey&&<LeadOverviewCharts data={analytics.data}/>}
   {metrics&&<details className="aw-reference-stage-details"><summary>All pipeline stages & filters</summary><section aria-label="CRM pipeline summary" className="aw-reference-stage-grid grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-6">
     {([["Total leads",metrics.total,""],["Approved clients",metrics.approved,"APPROVED"],["Expired clients",metrics.expired??0,"EXPIRED"],["PENDING",metrics.pending,"PENDING"],["CALL NOT PICKING",metrics.callNotPicking??0,"CALL_NOT_PICKING"],["CALL BUSY",metrics.callBusy??0,"CALL_BUSY"],
       ["YET TO CALL",metrics.yetToCall,"YET_TO_CALL"],["AWAITING REPLY",metrics.awaitingReply??0,"AWAITING_REPLY"],["FOLLOW UP",metrics.followUp,"FOLLOW_UP"],
       ["MEETING PROCESS",metrics.meetingProcess,"MEETING_PROCESS"],["DECISION PENDING",metrics.decisionPending,"DECISION_PENDING"],
       ["AGREEMENT PENDING",metrics.agreementPending,"AGREEMENT_PENDING"],["DORMANT LEADS",metrics.dormant??0,"DORMANT"],["REJECTED",metrics.rejected,"REJECTED"]] as const).map(([label,value,filter])=>
       <button type="button" key={label} className="aw-v3-pipeline-metric" aria-pressed={stage===filter}
         title={filter==="APPROVED"?"Show approved leads":filter?"Filter register by "+label:"Show all stages"}
         onClick={()=>{setStage(filter);setTotalLeads(null);setCursor(null);setHistory([]);}}>
         <p className="text-xs text-slate-500">{label}</p>
         <p className="mt-1 text-xl font-semibold">{value}</p>
       </button>)}
   </section></details>}
   {!loading&&<div className="aw-module-meta"><span className="aw-module-pill">{decisionPendingOnly?"All-time decisions":"Leads pipeline"}</span><span className="aw-module-count">{decisionPendingOnly&&totalLeads!==null?totalLeads+(totalLeads===1?" matching lead":" matching leads"):items.length+" on this page"}</span><span className="aw-module-pill aw-module-pill-muted">{stage?stageLabel(stage as Stage):"ALL STAGES"}</span>{metrics&&<button type="button" className="aw-module-pill" aria-pressed={stage==="DORMANT"} onClick={()=>{setStage(stage==="DORMANT"?"":"DORMANT");setTotalLeads(null);setCursor(null);setHistory([]);}}>Dormant Leads · {metrics.dormant??0}</button>}</div>}
   {error&&<Notice kind="error">{error}</Notice>}
   {message&&<Notice kind="success">{message}</Notice>}
   <div className="aw-directory-layout">
     <div className="space-y-5">
       <Card title={decisionPendingOnly?"Decision pending register":"Lead register"}>
         <div className="aw-lead-toolbar">
           <input aria-label="Search leads" className="field min-w-[175px] flex-1" value={search}
             onChange={e=>{setSearch(e.target.value);setTotalLeads(null);setCursor(null);setHistory([]);}} placeholder="Search name, business or phone"/>
           {!decisionPendingOnly&&<select aria-label="Filter by stage" className="field" value={stage} onChange={e=>{setStage(e.target.value);setTotalLeads(null);setCursor(null);setHistory([]);}}>
             <option value="">ALL STAGES</option>{stages.map(x=><option key={x} value={x}>{stageLabel(x)}</option>)}
           </select>}
           <select aria-label="Filter by temperature" className="field" value={temperatureFilter} onChange={e=>{setTemperatureFilter(e.target.value as ""|LeadTemperature);setTotalLeads(null);setCursor(null);setHistory([]);}}>
             <option value="">All temperatures</option>{temperatures.map(x=><option key={x} value={x}>{temperatureLabels[x]}</option>)}
           </select>
           <select aria-label="Filter by lead source" className="field" value={sourceFilter} onChange={e=>{setSourceFilter(e.target.value as ""|LeadSource);setTotalLeads(null);setCursor(null);setHistory([]);}}>
             <option value="">All sources</option>{leadSources.map(x=><option key={x.value} value={x.value}>{x.label}</option>)}
           </select>
<select className="field" aria-label="Sort leads on this page" value={sortBy} onChange={e=>{setSortBy(e.target.value as typeof sortBy);setTotalLeads(null);setCursor(null);setHistory([]);}}>
  <option value="businessName">Business</option><option value="contactName">Contact</option><option value="status">Stage</option><option value="createdAt">Created</option>
 </select><button type="button" className="btn-secondary" aria-label="Reverse lead sort" onClick={()=>{setDescending(x=>!x);setTotalLeads(null);setCursor(null);setHistory([]);}}>{descending?"Descending ↓":"Ascending ↑"}</button>
           <button type="button" className="btn-secondary" disabled={(decisionPendingOnly||!stage)&&!sourceFilter&&!temperatureFilter&&!search} onClick={()=>{setStage("");setSourceFilter("");setTemperatureFilter("");setSearch("");setTotalLeads(null);setCursor(null);setHistory([]);}}>Clear filters</button>
         </div>
         {canDelete&&<div className="mt-3 flex flex-wrap items-center gap-3" aria-label="Bulk lead actions">
           <span role="status">{selectedCount} selected · up to 100 across pages</span>
           <button type="button" className="btn-secondary" disabled={!selectedCount||busy} onClick={()=>setCheckedLeads({})}>Clear selection</button>
           <button type="button" className="btn-secondary" disabled={!selectedCount||busy||loading} onClick={()=>void deleteSelectedLeads()}>
             Delete selected ({selectedCount})
           </button>
         </div>}
         {loading&&<div className="aw-lead-sync" role="status" aria-live="polite">
           <RefreshCw size={15} className="aw-lead-sync-icon" aria-hidden="true"/>
           {items.length?"Refreshing leads…":"Loading lead records…"}
         </div>}
         {!loading&&!items.length&&<p className="aw-directory-empty-line">{decisionPendingOnly?"No decision pending leads match these filters.":"No matching leads. Add a prospect or change the filters."}</p>}
          <div className="aw-register-scroll mt-4"><table className="aw-register-table" aria-label="Leads directory" aria-busy={loading}>
            <thead><tr>{canDelete&&<th scope="col"><input type="checkbox" aria-label="Select all leads on this page"
              checked={items.length>0&&items.every(lead=>checkedLeads[lead.id]!==undefined)} disabled={loading||busy||!items.length}
              ref={node=>{if(node)node.indeterminate=items.some(lead=>checkedLeads[lead.id]!==undefined)&&!items.every(lead=>checkedLeads[lead.id]!==undefined);}}
              onChange={e=>{const checked=e.target.checked;setCheckedLeads(previous=>{
                const next={...previous};for(const lead of items){if(checked&&Object.keys(next).length<100)next[lead.id]=lead.version;else if(!checked)delete next[lead.id];}return next;
              });}}/></th>}<th>Business name</th><th>Source</th><th>Next contact</th><th>Stage</th><th>Call</th><th>Contact name</th><th>Business type</th><th>Date added</th><th>Location</th><th>Meeting / status notes</th></tr></thead>
           <tbody>{loading&&!items.length?
             Array.from({length:5},(_,i)=><tr key={"loading-"+i} aria-hidden="true" className="aw-lead-loading-row">
               {Array.from({length:canDelete?11:10},(_,j)=><td key={j}><div className="aw-lead-skeleton"/></td>)}
             </tr>):sorted.map(l=><tr key={l.id} tabIndex={0}
             aria-label={"Open lead "+(l.contactName||l.businessName)}
             className={"aw-lead-clickable"+(selected?.id===l.id?" aw-register-selected":"")}
             onClick={()=>void open(l.id,true)}
             onKeyDown={e=>{if(e.target!==e.currentTarget)return;
               if(e.key==="Enter"||e.key===" "){e.preventDefault();void open(l.id,true);}}}>
             {canDelete&&<td onClick={e=>e.stopPropagation()}><input type="checkbox" aria-label={"Select lead "+(l.contactName||l.businessName)}
               checked={checkedLeads[l.id]!==undefined} disabled={busy||loading||(selectedCount>=100&&checkedLeads[l.id]===undefined)}
               onChange={e=>selectLead(l,e.target.checked)}/></td>}
             <td><span className="aw-reference-business"><span className="aw-reference-lead-avatar" aria-hidden="true">{l.businessName.startsWith("Lead ")?"—":l.businessName.trim().split(/\s+/).slice(0,2).map(w=>w[0]).join("").toUpperCase()}</span><span className="aw-crm-business-temperature"><span className="aw-crm-temperature-dot" data-temperature={l.temperature??"UNCLASSIFIED"} role="img" aria-label={"Lead temperature: "+temperatureLabels[l.temperature??"UNCLASSIFIED"]} title={temperatureLabels[l.temperature??"UNCLASSIFIED"]}/>{l.businessName.startsWith("Lead ")?"Business pending":l.businessName}</span></span></td>
             <td>{sourceLabel(l.source)}</td>
             <td>{l.status==="MEETING_PROCESS"&&l.meetingAt?fmt(l.meetingAt):l.status==="FOLLOW_UP"&&l.nextFollowUpAt?new Date(l.nextFollowUpAt.slice(0,10)+"T12:00:00Z").toLocaleDateString("en-IN",{timeZone:"UTC",dateStyle:"medium"}):"—"}</td>
             <td><StatusBadge status={l.status} rectangular uppercase/></td>
             <td className="aw-crm-phone-cell">{l.phone?<a href={callHref(l.phone)} className="aw-lead-action" aria-label={"Call "+l.phone}
               title={"Call "+l.phone} onClick={e=>e.stopPropagation()}>
               <PhoneCall size={17} aria-hidden="true"/></a>:<span title="No phone number">—</span>}</td>
             <td>{l.contactName||"Name pending"}</td><td><div>{l.businessType||"Not recorded"}</div>{l.businessSubtype&&<div className="text-xs text-slate-400">{l.businessSubtype}</div>}</td>
             <td><time dateTime={l.createdAt} title="Automatically recorded when this lead was created">{fmt(l.createdAt)}</time></td>
             <td className="aw-crm-location-cell">{l.googleMapsUrl?<a href={l.googleMapsUrl} target="_blank" rel="noopener noreferrer"
               className="aw-lead-action" aria-label={"Open Google Maps for "+(l.contactName||l.businessName)}
               title={l.location?.trim()||"Open location in Google Maps"} onClick={e=>e.stopPropagation()}>
               <MapPin size={17} aria-hidden="true"/></a>:<span className="aw-lead-no-location" title={l.location?.trim()||"Location link not added"} aria-label="Location link not added"><MapPin size={17} aria-hidden="true"/></span>}</td>
             <td className="aw-lead-notes-cell"><div className={"aw-lead-notes-preview"+(!l.stageNote?.trim()?" aw-lead-notes-empty":"")} title={l.stageNote||"No notes yet"}>{l.stageNote?.trim()||"No notes yet"}</div>
               {l.status==="FOLLOW_UP"&&l.nextFollowUpAt&&<div className="aw-crm-next-action" data-overdue={l.nextFollowUpAt.slice(0,10)<new Date(Date.now()+330*60_000).toISOString().slice(0,10)}>Follow-up: {new Date(l.nextFollowUpAt.slice(0,10)+"T12:00:00Z").toLocaleDateString("en-IN",{timeZone:"UTC",dateStyle:"medium"})}</div>}
               {l.status==="MEETING_PROCESS"&&l.meetingAt&&<div className="aw-crm-next-action">Meeting: {new Date(l.meetingAt).toLocaleString("en-IN",{timeZone:"Asia/Kolkata",dateStyle:"medium",timeStyle:"short"})}</div>}</td>
           </tr>)}</tbody></table></div>
         <div className="mt-4 flex items-center justify-between gap-3">
           <button type="button" className="btn-secondary" aria-label="Previous leads page" disabled={!history.length||loading} onClick={()=>{setCursor(history[history.length-1]||null);setHistory(h=>h.slice(0,-1));}}>Previous</button>
           <span className="aw-register-page" aria-live="polite">{loading?"Loading page…":totalLeads===null?"Lead count unavailable":totalLeads===0?"Page 1 of 1 · Leads 0 of 0":`Page ${leadsPage} of ${leadsPageCount} · Leads ${leadsRangeStart}–${leadsRangeEnd} of ${totalLeads}`}</span>
           <button type="button" className="btn-secondary" aria-label="Next leads page" disabled={!nextCursor||loading} onClick={()=>{setHistory(h=>[...h,cursor||""]);setCursor(nextCursor);}}>Next page</button>
         </div>
       </Card>
       {canCreate&&creating&&<DirectoryModal title="Add lead"
         description="Enter the phone number and select how the lead was acquired. WhatsApp webhook leads are categorized automatically."
         onClose={()=>{if(!busy)setCreating(false);}}>
         <form onSubmit={create} className="space-y-3">
           <FormField id="new-lead-phone" label="Phone number">
             <input id="new-lead-phone" aria-label="Phone number" className="field" type="tel"
               autoFocus required minLength={7} maxLength={40} placeholder="+91 98765 43210"
               value={created.phone} onChange={e=>setCreated(v=>({...v,phone:e.target.value}))}/>
           </FormField>
           <FormField id="new-lead-source" label="Lead source">
             <select id="new-lead-source" aria-label="Lead source" className="field" required
               value={created.source} onChange={e=>setCreated(v=>({...v,source:e.target.value as LeadSource}))}>
               {leadSources.map(x=><option key={x.value} value={x.value}>{x.label}</option>)}
             </select>
           </FormField>
           <div className="aw-directory-modal-actions">
             <button className="btn-secondary" type="button" disabled={busy} onClick={()=>setCreating(false)}>Cancel</button>
             <button className="btn-primary" type="submit" disabled={busy}>{created.source==="COLD_MESSAGE"?"Add to AWAITING REPLY":"Add to PENDING"}</button>
           </div>
         </form>
       </DirectoryModal>}
     </div>
     <div className="space-y-5">
       {selected?<Card title={"Lead: "+selected.businessName} description={"Version "+selected.version+" · "+selected.status}>
         <div ref={leadDetailsRef} className="space-y-5 scroll-mt-24">
           <p className="text-xs text-slate-500">Created {fmt(selected.createdAt)} · Source: {sourceLabel(selected.source)}</p>
           {selected.phone&&<a className="aw-lead-location-link" href={callHref(selected.phone)}>
             <PhoneCall size={16} aria-hidden="true"/>Call {selected.phone}</a>}
           {selected.googleMapsUrl&&!selected.canEdit&&<a className="aw-lead-location-link" href={selected.googleMapsUrl}
             target="_blank" rel="noopener noreferrer"><MapPin size={16} aria-hidden="true"/>Open location in Google Maps</a>}
           {selected.status==="FOLLOW_UP"&&selected.nextFollowUpAt&&
             <p className="aw-lead-followup-scheduled">Follow-up scheduled for <strong>{new Date(selected.nextFollowUpAt.slice(0,10)+"T12:00:00Z").toLocaleDateString("en-IN",{timeZone:"UTC",dateStyle:"long"})}</strong></p>}
           {selected.status==="MEETING_PROCESS"&&selected.meetingAt&&
             <p className="aw-lead-meeting-scheduled">Meeting scheduled for <strong>{new Date(selected.meetingAt).toLocaleString("en-IN",{timeZone:"Asia/Kolkata",dateStyle:"long",timeStyle:"short"})} IST</strong></p>}
           {selected.status==="APPROVED"&&<p className="text-sm">Approved. This phone is now linked to a <Link className="underline" href={selected.linkedClientId?"/app/clients/"+selected.linkedClientId:"/app/clients"}>client record</Link>.</p>}
           {selected.canEdit&&!isAdmin?<form onSubmit={edit} className="space-y-3">
             {(["contactName","businessName"] as const).map(k=>
               <FormField key={k} id={"edit-"+k} label={k==="contactName"?"Contact name":"Business name"}>
                 <input id={"edit-"+k} className="field scroll-mt-24" maxLength={k==="businessName"?180:160}
                   value={updating[k]} onChange={e=>setUpdating(v=>({...v,[k]:e.target.value}))}/>
               </FormField>)}
             <BusinessTypeFields id="edit-businessType" value={updating.businessType} subtype={updating.businessSubtype} onChange={(businessType,businessSubtype)=>setUpdating(v=>({...v,businessType,businessSubtype}))}/>
             <section aria-label="Lead location" className="aw-lead-location-section">
               <h3 className="text-sm font-semibold">Location</h3>
               <FormField id="edit-location" label="Address">
                 <input id="edit-location" className="field" maxLength={240}
                   placeholder="Meeting address or business location"
                   value={updating.location}
                   onChange={e=>setUpdating(v=>({...v,location:e.target.value}))}/>
               </FormField>
               <FormField id="edit-google-maps-url" label="Google Maps link">
                 <input id="edit-google-maps-url" type="url" className="field" maxLength={1000}
                   placeholder="https://maps.app.goo.gl/..."
                   value={updating.googleMapsUrl}
                   onChange={e=>setUpdating(v=>({...v,googleMapsUrl:e.target.value}))}/>
               </FormField>
               {selected.googleMapsUrl&&<a className="aw-lead-location-link" href={selected.googleMapsUrl}
                 target="_blank" rel="noopener noreferrer"><MapPin size={16} aria-hidden="true"/>View saved location</a>}
             </section>
             <FormField id="edit-source" label="Lead source">
               <select id="edit-source" className="field" value={editSource} onChange={e=>setEditSource(e.target.value as LeadSource)}>
                 {leadSources.map(x=><option key={x.value} value={x.value}>{x.label}</option>)}
               </select>
             </FormField>
             <FormField id="edit-temperature" label="Lead temperature" help="Optional qualification. Leave Unclassified until you know the prospect’s interest.">
               <select id="edit-temperature" className="field" value={editTemperature} onChange={e=>setEditTemperature(e.target.value as LeadTemperature)}>{temperatures.map(x=><option key={x} value={x}>{temperatureLabels[x]}</option>)}</select>
             </FormField>
             <FormField id="edit-stage" label="Lead status" help={selected.status==="APPROVED"?(selected.canExpire?"Agreement ended. You can now select Expired and save.":"End this client's agreement in Clients to unlock Expired."):selected.status==="EXPIRED"?"This former client remains recorded in its original acquisition cycle.":selected.status==="DORMANT"?"This prospect is inactive. Choose an active stage to reactivate it.":undefined}><select id="edit-stage" className="field" value={editStage} disabled={selected.status==="EXPIRED"}
               onChange={e=>setEditStage(e.target.value as Stage)}>{(selected.status==="APPROVED"?["APPROVED","EXPIRED"] as const:selected.status==="EXPIRED"?["EXPIRED"] as const:stages.filter(x=>x!=="EXPIRED")).map(x=><option key={x} value={x} disabled={x==="EXPIRED"&&selected.status==="APPROVED"&&!selected.canExpire}>{stageLabel(x)}</option>)}</select></FormField>
             {editStage==="FOLLOW_UP"&&<section className="aw-lead-followup-field" aria-label="Follow-up schedule">
               <FormField id="lead-follow-up-on" label="Follow-up date">
                 <input id="lead-follow-up-on" className="field" type="date" required
                   aria-label="Follow-up date" value={followUpOn}
                   onChange={e=>setFollowUpOn(e.target.value)}/>
               </FormField>
               <p>See scheduled follow-ups in the Follow-ups workspace. Change this date to reschedule.</p>
             </section>}
             {editStage==="MEETING_PROCESS"&&<section className="aw-lead-meeting-field" aria-label="Meeting schedule">
               <FormField id="lead-meeting-on" label="Meeting date">
                 <input id="lead-meeting-on" type="date" className="field" required
                   aria-label="Meeting date" value={meetingOn} onChange={e=>setMeetingOn(e.target.value)}/>
               </FormField>
               <FormField id="lead-meeting-time" label="Meeting time">
                 <input id="lead-meeting-time" type="time" className="field" required
                   aria-label="Meeting time" value={meetingTime} onChange={e=>setMeetingTime(e.target.value)}/>
               </FormField>
               <p>India Standard Time (IST). See scheduled meetings in the Meetings workspace.</p>
             </section>}
             <FormField id="lead-status-note" label={"Note for "+stageLabel(editStage)}>
               <textarea id="lead-status-note" className="field min-h-20" maxLength={2000}
                 placeholder="Call summary, meeting outcome, or reason for approval"
                 value={stageNote} onChange={e=>{const value=e.target.value;latestStageNote.current=value;setStageNote(value);setNoteSaveState("idle");try{window.localStorage.setItem(draftKey(selected.id),value);}catch{ /* Browser storage may be unavailable. */ }}}/>
               <p className="aw-lead-note-save-state" data-state={noteSaveState} role="status">{noteSaveState==="saving"?"Saving to CRM…":noteSaveState==="saved"?"Saved to CRM":noteSaveState==="error"?"Save failed; draft retained on this device.":"Notes save automatically."}</p>
             </FormField>
             <button className="btn-primary" type="submit" disabled={busy}>Save details and stage</button>
           </form>:<p className="text-sm text-slate-600">Basic lead details are shared; editing and private activity require permission.</p>}
           {canDelete&&<div className="border-t border-slate-200/20 pt-4">
             <button type="button" className="btn-secondary" disabled={busy} onClick={()=>void deleteLead()}>
               <Trash2 className="mr-2 inline h-4 w-4"/>Delete lead
             </button>
             <p className="mt-2 text-xs text-slate-500">Permanently removes the lead and its CRM activity. Converted clients and deletion audit records remain.</p>
           </div>}
           {selected.canEdit&&!isAdmin&&<form className="space-y-2 border-t pt-4" onSubmit={saveNote}>
             <FormField id="activity-note" label="Activity note"><textarea id="activity-note" className="field min-h-20" required maxLength={2000}
               value={note} onChange={e=>setNote(e.target.value)}/></FormField>
             <button className="btn-secondary" type="submit" disabled={busy||!note.trim()}>Add note</button>
           </form>}
           {selected.canEdit&&!isAdmin&&<div className="border-t pt-4">
             <h3 className="font-semibold">Activity timeline</h3>
             <div className="mt-3 space-y-2">{selected.activities.filter(a=>a.kind!=="OWNER_ASSIGNED").map(a=><div key={a.id} className="rounded-lg bg-slate-50 p-3 text-xs">
               <p className="font-semibold">{a.kind.replaceAll("_"," ")} · {a.actor.displayName}</p>
               {a.note&&<p className="mt-1 whitespace-pre-wrap">{a.note}</p>}
               <p className="mt-1 text-slate-500">{fmt(a.createdAt)}</p>
             </div>)}</div>
           </div>}
         </div>
       </Card>:null}

     </div>
   </div>
   {metrics&&<div className="aw-v3-lead-panels">
    <section className="aw-v3-chart-card" aria-label="Live sales pipeline distribution">
     <div className="aw-v3-chart-heading"><div><h2>Pipeline distribution</h2>
      <p>Live stage counts for the selected acquisition cycle, not just the current table page.</p></div>
      <Link href="/app/reports" className="aw-v3-chart-action">Reporting</Link>
     </div>
     <div className="aw-v3-bars">
      {([["Awaiting reply",metrics.awaitingReply??0],["Follow up",metrics.followUp],["Meeting process",metrics.meetingProcess],
        ["Decision pending",metrics.decisionPending],["Agreement pending",metrics.agreementPending],
        ["Dormant leads",metrics.dormant??0],["Approved",metrics.approved],["Expired",metrics.expired??0]] as const).map(([label,value])=>
       <div className="aw-v3-bar-row" key={label}>
        <span className="aw-v3-bar-label">{label}</span>
        <span className="aw-v3-bar-track" role="img" aria-label={label+": "+value+" leads"}>
         <span style={{width:(metrics.total?value/metrics.total*100:0)+"%"}}/>
        </span><strong>{value}</strong>
       </div>)}
     </div>
    </section>
    <section className="aw-v3-chart-card aw-v3-conversion-card" aria-label="Pipeline conversion summary">
     <div className="aw-v3-chart-heading"><div><h2>Conversion performance</h2>
      <p>Based on live conversions for the selected acquisition cycle.</p></div></div>
     <div className="aw-v3-conversion-value">{Number(metrics.conversionRatePercent).toLocaleString("en-IN",{maximumFractionDigits:1})}%</div>
     <p className="aw-v3-conversion-detail">{metrics.converted} converted from {metrics.total} total leads</p>
     <div className="aw-v3-conversion-track"><span style={{width:Math.min(100,Math.max(0,Number(metrics.conversionRatePercent)))+"%"}}/></div>
     <div className="aw-v3-chart-links"><Link href="/app/follow-ups">Follow-ups</Link><Link href="/app/meetings">Meetings</Link><Link href="/app/clients">Clients</Link></div>
    </section>
   </div>}
 </div>;
}

function LeadOverviewCharts({data}:{data:LeadOverviewAnalytics}){
 const observed=data.trends.daily;
 const dates=new Map(observed.map(day=>[day.name,day.count]));
 const days=observed.length?Array.from({length:Math.round((Date.parse(observed[observed.length-1].name)-Date.parse(observed[0].name))/86400000)+1},(_,i)=>{
   const name=new Date(Date.parse(observed[0].name)+i*86400000).toISOString().slice(0,10);
   return {name,count:dates.get(name)??0};
 }):[];
 let sum=0;
 const rows=days.map(day=>({name:day.name,count:sum+=day.count}));
 const max=Math.max(1,sum),width=600,height=148,px=14,py=13;
 const pts=rows.map((r,i)=>[px+i/Math.max(1,rows.length-1)*(width-2*px),height-py-r.count/max*(height-2*py)]);
 const line=pts.map(([x,y])=>x+","+y).join(" ");
 const area=pts.length?px+","+(height-py)+" "+line+" "+pts[pts.length-1][0]+","+(height-py):"";
 const colours=["#5a9eff","#f5b555","#51c9d7","#a68af9","#49d7a8"];
 const total=data.sources.reduce((a,b)=>a+b.total,0);
 let run=0;
 const stops=data.sources.map((source,i)=>{const before=run;run+=total?source.total/total*100:0;return colours[i%colours.length]+" "+before+"% "+run+"%";});
 const code=(name:string)=>name==="META_LEADS"?"Meta Leads":name==="COLD_CALL"?"Cold calls":name==="COLD_MESSAGE"?"Cold messages":name==="REFERRAL"?"Referrals":name==="GOOGLE_ADS"?"Google Ads":name.replaceAll("_"," ");
 const fmtDay=(name:string)=>new Date(name+"T00:00:00Z").toLocaleDateString("en-IN",{day:"numeric",month:"short",timeZone:"UTC"});
 return <div className="aw-reference-lead-grid">
  <section className="aw-v3-chart-card">
   <div className="aw-v3-chart-heading"><div><h2>Lead acquisition</h2><p>Cumulative leads acquired · Selected cycle</p></div></div>
   {rows.length?<><svg className="aw-reference-chart-svg" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Cumulative lead acquisition: ${sum} leads across ${rows.length} days`}>
    <defs><linearGradient id="reference-lead-area" x1="0" x2="0" y1="0" y2="1"><stop stopColor="#49d7a8" stopOpacity=".35"/><stop offset="1" stopColor="#49d7a8" stopOpacity=".02"/></linearGradient></defs>
    {[0,.5,1].map(n=><line key={n} x1={px} x2={width-px} y1={height-py-(height-2*py)*n} y2={height-py-(height-2*py)*n} stroke="var(--ui-grid)" strokeDasharray="3 5"/>)}
    <polygon points={area} fill="url(#reference-lead-area)"/><polyline points={line} fill="none" stroke="#49d7a8" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/>
    {pts.map(([x,y],i)=><circle key={rows[i].name} cx={x} cy={y} r={i===pts.length-1?4:2} fill="#49d7a8"><title>{rows[i].name}: {rows[i].count} total</title></circle>)}
   </svg><div className="aw-reference-axis">{[0,Math.floor((rows.length-1)/2),rows.length-1].filter((v,i,a)=>a.indexOf(v)===i).map(i=><span key={i}>{fmtDay(rows[i].name)}</span>)}</div></>:<p className="aw-lead-empty">No leads recorded in this cycle.</p>}
  </section>
  <section className="aw-v3-chart-card">
   <div className="aw-v3-chart-heading"><div><h2>Lead sources</h2><p>Acquisition channels · Selected cycle</p></div></div>
   <div className="aw-reference-donut-layout"><div className="aw-reference-ring" style={{background:total?`conic-gradient(${stops.join(",")})`:"var(--ui-track)"}} role="img" aria-label={`${total} leads by source`}><strong>{total}</strong></div>
    <div className="aw-reference-legend">{data.sources.map((source,i)=><div key={source.name}><i style={{background:colours[i%colours.length]}}/><span>{code(source.name)}</span><b>{source.total}</b></div>)}</div>
   </div>
  </section>
 </div>;
}
