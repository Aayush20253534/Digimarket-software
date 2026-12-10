"use client";
import {useCallback,useEffect,useState} from "react";
import {ChevronLeft,ChevronRight,Wallet} from "lucide-react";
import {useAuth} from "@/components/auth-provider";
import {Spinner} from "@/components/ui";

type Totals={spent:string;pending:string;entries:number};
type Cycle=Totals&{name?:string;from:string;to:string;displayTo?:string;budget:string|null;remaining:string|null;agreementStart:string};
type Report={today:string;agreementStartOn:string|null;cycles:Cycle[];outsideAgreement:Totals};
const money=(value:string|null)=>value===null?"Not set":new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR",minimumFractionDigits:0,maximumFractionDigits:2}).format(Number(value));
const date=(value:string)=>new Date(value+"T00:00:00Z").toLocaleDateString("en-IN",{day:"numeric",month:"short",year:"numeric",timeZone:"UTC"});
const range=(cycle:Cycle)=>date(cycle.from)+" – "+date(cycle.displayTo??cycle.to);
const overspent=(value:string|null)=>value!==null&&Number(value)<0;

// Compatibility for older API builds which split the final anniversary into a
// second one-day budget. Merge only the terminal day of the same agreement;
// never merge actual renewals or infer missing spend.
function normalizeCycles(report:Report,agreementEnd:string|null):Report{
 const cycles=[...report.cycles].sort((a,b)=>b.from.localeCompare(a.from));
 const terminal=cycles[0],previous=cycles[1];
 if(agreementEnd&&terminal&&previous&&!terminal.displayTo&&!previous.displayTo&&
   terminal.from===agreementEnd&&terminal.to===agreementEnd&&
   terminal.agreementStart===previous.agreementStart&&terminal.agreementStart===report.agreementStartOn&&
   terminal.budget===previous.budget&&
   new Date(Date.parse(previous.to+"T00:00:00Z")+86400000).toISOString().slice(0,10)===terminal.from){
  const spent=(Number(previous.spent)+Number(terminal.spent)).toFixed(4);
  const pending=(Number(previous.pending)+Number(terminal.pending)).toFixed(4);
  cycles.splice(0,2,{...previous,to:agreementEnd,displayTo:agreementEnd,spent,pending,
   entries:previous.entries+terminal.entries,
   remaining:previous.budget===null?null:(Number(previous.budget)-Number(spent)).toFixed(4)});
 }
 // An old API uses inclusive dates; display the next boundary only if another
 // adjacent cycle exists within the same agreement.
 return {...report,cycles:cycles.map((c,i)=>c.displayTo?c:{...c,displayTo:i>0&&cycles[i-1]!.agreementStart===c.agreementStart&&new Date(Date.parse(c.to+"T00:00:00Z")+86400000).toISOString().slice(0,10)===cycles[i-1]!.from?cycles[i-1]!.from:c.to})};
}

export function ClientAdBudgetSpent({clientId,agreementEnd=null,summaryOnly=false}:{clientId:string;agreementEnd?:string|null;summaryOnly?:boolean}){
 const {session,request}=useAuth();
 const allowed=!!session?.identity.permissions.includes("finance.read.all");
 const [data,setData]=useState<Report|null>(null);
 const [selectedFrom,setSelectedFrom]=useState("");
 useEffect(()=>setSelectedFrom(""),[clientId]);
 const [loading,setLoading]=useState(true),[error,setError]=useState("");
 const load=useCallback(async()=>{
  setLoading(true);setError("");setData(null);
  try{
   const result=await request<Report>("/clients/"+clientId+"/ad-budget-spent");
   if(!Array.isArray(result?.cycles))throw Error("Ad budget API update required.");
   setData(normalizeCycles(result,agreementEnd));
  }catch(e){setError(e instanceof Error?e.message:"Unable to load ad spend");}
  finally{setLoading(false);}
 },[clientId,agreementEnd,request]);
 useEffect(()=>{if(allowed)void load();},[allowed,load]);
 if(!session)return <Spinner label="Checking ad budget access…"/>;
 if(!allowed)return null;
 const current=data?.cycles.find(c=>c.from<=data.today&&c.to>=data.today);
 const cycles=data?.cycles??[];
 const defaultCycle=current??cycles.find(c=>c.to<(data?.today??""))??cycles[cycles.length-1];
 const selected=cycles.find(c=>c.from===selectedFrom)??defaultCycle;
 const selectedIndex=selected?cycles.findIndex(c=>c.from===selected.from):-1;
 const status=(cycle:Cycle)=>cycle.from>(data?.today??"")?"Upcoming cycle":cycle.to<(data?.today??"")?"Previous cycle":"Current cycle";
 return <section className="aw-client-panel aw-client-ad-budget space-y-5" aria-label="Ad Budget Spent">
  <div className="aw-client-panel-heading">
   <h2 className="flex items-center gap-2"><Wallet size={21}/>Client Meta Ad Spend</h2>
   {selected&&<div className="aw-client-ad-cycle" title={"Includes "+date(selected.from)+" through "+date(selected.to)+"."}>
    <span>{status(selected)}</span>
    <div className="flex items-center gap-2">
     <button type="button" className="aw-client-btn" aria-label="Previous agreement cycle" disabled={selectedIndex<0||selectedIndex>=cycles.length-1} onClick={()=>setSelectedFrom(cycles[selectedIndex+1]!.from)}><ChevronLeft size={16}/></button>
     <strong>{selected.name&&<small className="block">{selected.name}</small>}{range(selected)}</strong>
     <button type="button" className="aw-client-btn" aria-label="Next agreement cycle" disabled={selectedIndex<=0} onClick={()=>setSelectedFrom(cycles[selectedIndex-1]!.from)}><ChevronRight size={16}/></button>
    </div>
   </div>}
  </div>
  {loading&&<Spinner label="Loading client ad budget…"/>}
  {error&&<p role="alert" className="aw-client-muted">{error} <button type="button" className="aw-client-btn" onClick={()=>void load()}>Retry</button></p>}
  {data&&<>
   {!selected&&<p className="aw-client-muted">{data.agreementStartOn?"No agreement cycles available.":"Set the agreement start date in the Agreement tab to enable monthly reporting."}</p>}
   {selected&&<div className="aw-client-metrics aw-client-ad-metrics">
    <div className="aw-client-stat"><span>Client Meta Ad Budget</span><strong>{money(selected.budget)}</strong></div>
    <div className="aw-client-stat"><span>Amount Spent</span><strong>{money(selected.spent)}</strong></div>
    <div className="aw-client-stat" data-overspent={overspent(selected.remaining)?"true":undefined}><span>Amount Remaining</span><strong>{money(selected.remaining)}</strong>{overspent(selected.remaining)&&<small>Overspent by {money(String(-Number(selected.remaining)))}</small>}</div>
   </div>}
   {!summaryOnly&&data.cycles.length>0&&<div className="overflow-x-auto"><table className="aw-client-table w-full" aria-label="Ad spend by client cycle"><thead><tr><th>Agreement cycle</th><th>Meta ad budget</th><th>Spent</th><th>Remaining</th></tr></thead><tbody>{data.cycles.map(c=><tr key={c.from}><td title={"Through "+date(c.to)+" inclusive"}><button type="button" className="aw-client-btn" aria-pressed={selected?.from===c.from} onClick={()=>setSelectedFrom(c.from)}>{c.name?c.name+": ":""}{range(c)}</button><small className="block">{status(c)}</small></td><td>{money(c.budget)}</td><td>{money(c.spent)}</td><td data-overspent={overspent(c.remaining)?"true":undefined}>{money(c.remaining)}{overspent(c.remaining)&&<small className="block">Overspent</small>}</td></tr>)}</tbody></table></div>}
   {!summaryOnly&&data.outsideAgreement.entries>0&&<p className="aw-client-muted">Recorded spend outside agreement cycles: {money(data.outsideAgreement.spent)} (not assigned to a cycle budget).</p>}
  </>}
 </section>;
}
