"use client";
import {useEffect,useRef,useState} from "react";
import {ClipboardList,Plus,Trash2,CheckCircle2,Save,Building2,Database,Filter,ChartNoAxesColumnIncreasing,NotebookPen,SquarePlus,Clock3,ArrowLeft,ArrowRight,Info} from "lucide-react";
import {meetingDiscoveryQuestions,type MeetingDiscoveryData} from "@digimarket/contracts";
import {useAuth} from "@/components/auth-provider";
import {AWNotice} from "@/components/aw-ui";
import {DirectoryModal} from "@/components/directory-modal";

type RecordData={revision:string|null;updatedAt:string|null;data:MeetingDiscoveryData;canEdit:boolean};
type Props={leadId:string;scheduledAt:string;businessName:string;onClose:()=>void;onSaved:()=>void;readOnly?:boolean};
export function MeetingDiscovery({leadId,scheduledAt,businessName,onClose,onSaved,readOnly=false}:Props){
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
 const editable=!readOnly&&!!record?.canEdit&&!saving;
 const dirty=!!record&&JSON.stringify(record.data)!==JSON.stringify(draft);
 const answered=draft.answers.filter(x=>x.answer.trim()).length;
 const sections=Array.from(new Set(meetingDiscoveryQuestions.map(q=>q.section)));
 const categoryItems=[
   {name:sections[0],icon:Building2,description:"Understand what the client does and who they serve."},
   {name:sections[1],icon:Database,description:"Understand project size, capacity and competitive strengths."},
   {name:sections[2],icon:Filter,description:"Explore how opportunities arrive and become confirmed orders."},
   {name:sections[3],icon:ChartNoAxesColumnIncreasing,description:"Understand current marketing, goals, investment and decisions."},
   {name:"Extra questions",icon:SquarePlus,description:"Add industry-specific follow-ups or questions you want to ask during this meeting."},
   {name:"Meeting notes & next steps",icon:NotebookPen,description:"Key insights, objections, requested assets, follow-up and agreed next meeting."},
 ];
 const [active,setActive]=useState(0);
 const pane=useRef<HTMLDivElement>(null);
 const activeCategory=categoryItems[active];
 const activeIcon=activeCategory.icon;
 const ActiveIcon=activeIcon;
 function chooseCategory(index:number){setActive(index);pane.current?.scrollTo({top:0,behavior:"instant"});}
 const countFor=(section:string)=>meetingDiscoveryQuestions.filter(q=>q.section===section&&draft.answers.some(a=>a.id===q.id&&a.answer.trim())).length;
 const totalFor=(section:string)=>meetingDiscoveryQuestions.filter(q=>q.section===section).length;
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
 return <DirectoryModal title="Discovery questions" description={businessName+" · "+new Date(scheduledAt).toLocaleString("en-IN",{timeZone:"Asia/Kolkata",dateStyle:"medium",timeStyle:"short"})+" IST"} onClose={close} panelClassName="aw-discovery-modal aw-discovery-workspace" headerLeading={<span className="aw-discovery-heading-icon" aria-hidden="true"><ClipboardList size={27}/></span>} headerAccessory={<span className="aw-discovery-duration"><Clock3 size={17} aria-hidden="true"/>38-minute playbook</span>} footer={<footer className="aw-discovery-footer"><span role="status">{dirty?<><Info size={17} aria-hidden="true"/>Unsaved changes</>:record?.updatedAt?<><CheckCircle2 size={17} aria-hidden="true"/>Saved {new Date(record.updatedAt).toLocaleString("en-IN",{timeZone:"Asia/Kolkata"})}</>:<><Info size={17} aria-hidden="true"/>No saved discovery yet</>}</span><div><button type="button" className="btn-secondary" disabled={saving} onClick={close}>Close</button>{!readOnly&&record?.canEdit&&<button type="button" className="btn-primary" disabled={!editable||!dirty} onClick={()=>void save()}><Save size={17} aria-hidden="true"/>{saving?"Saving…":"Save discovery"}</button>}</div></footer>}>
 <section className="aw-discovery-layout">
   <aside className="aw-discovery-sidebar">
     <div className="aw-discovery-progress">
       <p>DISCOVERY PROGRESS</p><strong>{answered} / 15 answered</strong><progress max={15} value={answered} aria-label="Discovery progress"/>
     </div>
     <nav className="aw-discovery-nav" aria-label="Discovery sections">
      {categoryItems.map((item,index)=>{const Icon=item.icon;return <button key={item.name} type="button" className={"aw-discovery-nav-item"+(index===4?" aw-discovery-nav-divider":"")} aria-current={active===index?"step":undefined} onClick={()=>chooseCategory(index)}><Icon size={21} aria-hidden="true"/><span>{item.name}</span>{index<4&&<small aria-hidden="true">{countFor(item.name)}/{totalFor(item.name)}</small>}</button>;})}
     </nav>
   </aside>
   <div className="aw-discovery-pane" ref={pane}>
    <div className="aw-discovery-active-title"><span className="aw-discovery-heading-icon" aria-hidden="true"><ActiveIcon size={25}/></span><div><h3>{activeCategory.name}</h3><p>{activeCategory.description}</p></div></div>
    {loading&&<p role="status">Loading saved discovery record…</p>}
    {error&&<AWNotice tone="error">{error}</AWNotice>}{success&&<AWNotice tone="success">{success}</AWNotice>}
    {record&&(readOnly||!record.canEdit)&&<AWNotice tone="info">Read-only discovery record for this meeting.</AWNotice>}
    {active<4&&<div className="aw-discovery-questions">{meetingDiscoveryQuestions.map((q,i)=>q.section===activeCategory.name?<div className="aw-discovery-item" key={q.id}><span className="aw-discovery-number" aria-hidden="true">{String(i+1).padStart(2,"0")}</span><label><strong>{q.title}</strong><span className="aw-discovery-item-hint">{q.question}</span><textarea className="field" rows={1} maxLength={3000} readOnly={!editable} value={draft.answers.find(a=>a.id===q.id)?.answer??""} aria-label={q.title+": "+q.question} placeholder="Capture their answer…" onChange={e=>{const answer=e.target.value;setDraft(v=>({...v,answers:[...v.answers.filter(a=>a.id!==q.id),{id:q.id,answer}]}));setSuccess("");}}/></label></div>:null)}</div>}
    {active===4&&<div className="aw-discovery-custom">
      {draft.customQuestions.map((q,i)=><div key={i} className="aw-discovery-custom-item"><label>Question {i+1}<input aria-label={"Question "+(i+1)} className="field" maxLength={500} readOnly={!editable} value={q.question} onChange={e=>{const question=e.target.value;setDraft(v=>({...v,customQuestions:v.customQuestions.map((a,n)=>n===i?{...a,question}:a)}));setSuccess("");}}/></label><label>Answer<textarea aria-label={"Answer "+(i+1)} className="field" rows={2} maxLength={3000} readOnly={!editable} value={q.answer} onChange={e=>{const answer=e.target.value;setDraft(v=>({...v,customQuestions:v.customQuestions.map((a,n)=>n===i?{...a,answer}:a)}));setSuccess("");}}/></label>{editable&&<button type="button" className="btn-secondary" onClick={()=>{setDraft(v=>({...v,customQuestions:v.customQuestions.filter((_,n)=>n!==i)}));setSuccess("");}}><Trash2 size={15}/>Remove question</button>}</div>)}
      {!draft.customQuestions.length&&<p className="aw-discovery-empty">No extra questions yet.</p>}
      {editable&&<button type="button" className="btn-secondary" disabled={draft.customQuestions.length>=20} onClick={()=>setDraft(v=>({...v,customQuestions:[...v.customQuestions,{question:"",answer:""}]}))}><Plus size={16}/>Add question</button>}
    </div>}
    {active===5&&<label className="aw-discovery-notes"><span>Meeting notes</span><textarea className="field" rows={9} maxLength={10000} readOnly={!editable} value={draft.notes} placeholder="Add meeting notes…" onChange={e=>{setDraft(v=>({...v,notes:e.target.value}));setSuccess("");}}/></label>}
    <div className="aw-discovery-section-actions">{active>0&&<button type="button" className="btn-secondary" onClick={()=>chooseCategory(active-1)}><ArrowLeft size={17}/>Back: {categoryItems[active-1].name}</button>}{active<categoryItems.length-1&&<button type="button" className="btn-secondary aw-discovery-next" onClick={()=>chooseCategory(active+1)}>Next: {categoryItems[active+1].name}<ArrowRight size={17}/></button>}</div>
   </div>
 </section></DirectoryModal>;
}
