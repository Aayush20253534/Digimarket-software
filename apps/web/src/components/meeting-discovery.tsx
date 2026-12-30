"use client";
import {useEffect,useState} from "react";
import {ClipboardList,Plus,Trash2,CheckCircle2,Save} from "lucide-react";
import {meetingDiscoveryQuestions,type MeetingDiscoveryData} from "@digimarket/contracts";
import {useAuth} from "@/components/auth-provider";
import {AWNotice} from "@/components/aw-ui";
import {DirectoryModal} from "@/components/directory-modal";

type RecordData={revision:string|null;updatedAt:string|null;data:MeetingDiscoveryData;canEdit:boolean};
type Props={leadId:string;scheduledAt:string;businessName:string;onClose:()=>void;onSaved:()=>void};
export function MeetingDiscovery({leadId,scheduledAt,businessName,onClose,onSaved}:Props){
 const {request}=useAuth();
 const [record,setRecord]=useState<RecordData|null>(null),[draft,setDraft]=useState<MeetingDiscoveryData>({answers:[],customQuestions:[],notes:""});
 const [error,setError]=useState(""),[saving,setSaving]=useState(false),[loading,setLoading]=useState(true),[success,setSuccess]=useState("");
 useEffect(()=>{
   let cancelled=false;
   const fetchData=async()=>{
     try{
       const r=await request<RecordData>("/leads/"+leadId+"/meeting-discovery?"+new URLSearchParams({scheduledAt}),{cache:"reload"});
       if(!cancelled){setRecord(r);setDraft(r.data);}
     }catch(e){if(!cancelled)setError(e instanceof Error?e.message:"Unable to load discovery record.");}
     finally{if(!cancelled)setLoading(false);}
   };
   void fetchData();return()=>{cancelled=true;};
 },[request,leadId,scheduledAt]);
 const editable=!!record?.canEdit&&!saving;
 const dirty=!!record&&JSON.stringify(record.data)!==JSON.stringify(draft);
 const answered=draft.answers.filter(x=>x.answer.trim()).length;
 const sections=Array.from(new Set(meetingDiscoveryQuestions.map(q=>q.section)));
 const close=()=>{if(!saving&&(!dirty||window.confirm("Discard unsaved discovery changes?")))onClose();};
 async function save(){
   if(!record||!editable)return;
   if(draft.customQuestions.some(q=>!q.question.trim())){setError("Please enter every custom question or remove the empty row.");return;}
   setSaving(true);setError("");setSuccess("");
   try{
     const updated=await request<RecordData>("/leads/"+leadId+"/meeting-discovery",{method:"PUT",body:{scheduledAt,revision:record.revision,data:draft}});
     setRecord(updated);setDraft(updated.data);setSuccess("Discovery record saved. Your answers and notes are stored with this meeting.");onSaved();
   }catch(e){setError(e instanceof Error?e.message:"Unable to save discovery record.");}
   finally{setSaving(false);}
 }
 return <DirectoryModal title="Discovery questions" description={businessName+" · "+new Date(scheduledAt).toLocaleString("en-IN",{timeZone:"Asia/Kolkata",dateStyle:"medium",timeStyle:"short"})+" IST"} onClose={close} panelClassName="aw-discovery-modal" footer={<footer className="aw-discovery-footer"><span>{dirty?"Unsaved changes":record?.updatedAt?<><CheckCircle2 size={15}/>Saved {new Date(record.updatedAt).toLocaleString("en-IN",{timeZone:"Asia/Kolkata"})}</>:"No saved discovery yet"}</span><div><button type="button" className="btn-secondary" disabled={saving} onClick={close}>Close</button>{record?.canEdit&&<button type="button" className="btn-primary" disabled={!editable||!dirty} onClick={()=>void save()}><Save size={16}/>{saving?"Saving…":"Save discovery"}</button>}</div></footer>}>
 <section className="aw-discovery">
   <div className="aw-discovery-hero"><ClipboardList size={25}/><div><p>AMPLIFYWORLD · SALES PLAYBOOK</p><h3>Understand before you propose.</h3><span>38-minute conversation · 15 discovery questions</span></div></div>
   <div className="aw-discovery-progress"><strong>{answered} / 15 answered</strong><progress max={15} value={answered}/></div>
   <p className="aw-discovery-helper">Ask naturally, listen carefully and note the client’s response. Skip questions already covered.</p>
   {loading&&<p role="status">Loading saved discovery record…</p>}
   {error&&<AWNotice tone="error">{error}</AWNotice>}{success&&<AWNotice tone="success">{success}</AWNotice>}
   {record&&!record.canEdit&&<AWNotice tone="info">Read-only discovery record for this meeting.</AWNotice>}
   {sections.map(section=><details className="aw-discovery-section" key={section} open={section===sections[0]}><summary>{section}<span>{meetingDiscoveryQuestions.filter(q=>q.section===section&&draft.answers.some(a=>a.id===q.id&&a.answer.trim())).length}/{meetingDiscoveryQuestions.filter(q=>q.section===section).length}</span></summary>
     {meetingDiscoveryQuestions.map((q,i)=>q.section===section?<label key={q.id} className="aw-discovery-question"><strong>{String(i+1).padStart(2,"0")} · {q.title}</strong><span>{q.question}</span><textarea className="field" rows={2} maxLength={3000} readOnly={!editable} value={draft.answers.find(a=>a.id===q.id)?.answer??""} placeholder="Capture their answer…" onChange={e=>{const answer=e.target.value;setDraft(v=>({...v,answers:[...v.answers.filter(a=>a.id!==q.id),{id:q.id,answer}]}));setSuccess("");}}/></label>:null)}
   </details>)}
   <div className="aw-discovery-section aw-discovery-extras"><h3>Extra questions</h3><p className="aw-discovery-helper">Add industry-specific follow-ups or questions you want to ask during this meeting.</p>
     {draft.customQuestions.map((q,i)=><div key={i} className="aw-discovery-question"><label>Question {i+1}<input aria-label={"Question "+(i+1)} className="field" maxLength={500} readOnly={!editable} value={q.question} onChange={e=>{const question=e.target.value;setDraft(v=>({...v,customQuestions:v.customQuestions.map((a,n)=>n===i?{...a,question}:a)}));}}/></label><label>Answer<textarea aria-label={"Answer "+(i+1)} className="field" rows={2} maxLength={3000} readOnly={!editable} value={q.answer} onChange={e=>{const answer=e.target.value;setDraft(v=>({...v,customQuestions:v.customQuestions.map((a,n)=>n===i?{...a,answer}:a)}));}}/></label>{editable&&<button type="button" className="btn-secondary" onClick={()=>setDraft(v=>({...v,customQuestions:v.customQuestions.filter((_,n)=>n!==i)}))}><Trash2 size={15}/>Remove question</button>}</div>)}
     {editable&&<button type="button" className="btn-secondary" disabled={draft.customQuestions.length>=20} onClick={()=>setDraft(v=>({...v,customQuestions:[...v.customQuestions,{question:"",answer:""}]}))}><Plus size={16}/>Add question</button>}
   </div>
   <label className="aw-discovery-section aw-discovery-extras"><h3>Meeting notes & next steps</h3><span className="aw-discovery-helper">Key insights, objections, requested assets, follow-up and agreed next meeting.</span><textarea className="field" rows={5} maxLength={10000} readOnly={!editable} value={draft.notes} placeholder="Add meeting notes…" onChange={e=>{setDraft(v=>({...v,notes:e.target.value}));setSuccess("");}}/></label>
   
 </section></DirectoryModal>;
}
