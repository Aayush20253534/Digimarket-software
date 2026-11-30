"use client";
import {useCallback,useEffect,useState} from "react";
import {Wallet} from "lucide-react";
import {useAuth} from "@/components/auth-provider";
import {Spinner} from "@/components/ui";

type Totals={spent:string;pending:string;entries:number};
type Cycle=Totals&{from:string;to:string;budget:string|null;remaining:string|null;agreementStart:string};
type Report={today:string;agreementStartOn:string|null;cycles:Cycle[];outsideAgreement:Totals};
const money=(value:string|null)=>value===null?"Not set":new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR",minimumFractionDigits:0,maximumFractionDigits:2}).format(Number(value));
const date=(value:string)=>new Date(value+"T00:00:00Z").toLocaleDateString("en-IN",{day:"numeric",month:"short",year:"numeric",timeZone:"UTC"});
// The visible second date is the next cycle boundary, not a second included day.
const nextDay=(value:string)=>new Date(Date.parse(value+"T00:00:00Z")+86400000).toISOString().slice(0,10);
const range=(cycle:Cycle)=>date(cycle.from)+" – "+date(nextDay(cycle.to));
const overspent=(value:string|null)=>value!==null&&Number(value)<0;

export function ClientAdBudgetSpent({clientId,summaryOnly=false}:{clientId:string;summaryOnly?:boolean}){
 const {session,request}=useAuth();
 const allowed=!!session?.identity.permissions.includes("finance.read.all");
 const [data,setData]=useState<Report|null>(null);
 const [loading,setLoading]=useState(true),[error,setError]=useState("");
 const load=useCallback(async()=>{
  setLoading(true);setError("");setData(null);
  try{
   const result=await request<Report>("/clients/"+clientId+"/ad-budget-spent");
   if(!Array.isArray(result?.cycles))throw Error("Ad budget API update required.");
   setData(result);
  }catch(e){setError(e instanceof Error?e.message:"Unable to load ad spend");}
  finally{setLoading(false);}
 },[clientId,request]);
 useEffect(()=>{if(allowed)void load();},[allowed,load]);
 if(!session)return <Spinner label="Checking ad budget access…"/>;
 if(!allowed)return null;
 const current=data?.cycles.find(c=>c.from<=data.today&&c.to>=data.today);
 const selected=current??data?.cycles[0];
 return <section className="aw-client-panel aw-client-ad-budget space-y-5" aria-label="Ad Budget Spent">
  <div className="aw-client-panel-heading">
   <h2 className="flex items-center gap-2"><Wallet size={21}/>Client Meta Ad Spend</h2>
   {selected&&<div className="aw-client-ad-cycle" title={"Includes "+date(selected.from)+" through "+date(selected.to)+". The final displayed date is the exclusive cycle boundary."}><span>{current?"Current cycle":"Last agreement cycle"}</span><strong>{range(selected)}</strong></div>}
  </div>
  {loading&&<Spinner label="Loading client ad budget…"/>}
  {error&&<p role="alert" className="aw-client-muted">{error} <button type="button" className="aw-client-btn" onClick={()=>void load()}>Retry</button></p>}
  {data&&<>
   {!selected&&<p className="aw-client-muted">{data.agreementStartOn?"No agreement cycle has started yet.":"Set the agreement start date in the Agreement tab to enable monthly reporting."}</p>}
   {selected&&<div className="aw-client-metrics aw-client-ad-metrics">
    <div className="aw-client-stat"><span>Client Meta Ad Budget</span><strong>{money(selected.budget)}</strong></div>
    <div className="aw-client-stat"><span>Amount Spent</span><strong>{money(selected.spent)}</strong></div>
    <div className="aw-client-stat" data-overspent={overspent(selected.remaining)?"true":undefined}><span>Amount Remaining</span><strong>{money(selected.remaining)}</strong>{overspent(selected.remaining)&&<small>Overspent by {money(String(-Number(selected.remaining)))}</small>}</div>
   </div>}
   {!summaryOnly&&data.cycles.length>0&&<div className="overflow-x-auto"><table className="aw-client-table w-full" aria-label="Monthly ad spend by agreement cycle"><thead><tr><th>Agreement cycle</th><th>Meta ad budget</th><th>Spent</th><th>Remaining</th></tr></thead><tbody>{data.cycles.map(c=><tr key={c.from}><td title={"Through "+date(c.to)+" inclusive"}>{range(c)}{current?.from===c.from&&<small className="block">Current cycle</small>}</td><td>{money(c.budget)}</td><td>{money(c.spent)}</td><td data-overspent={overspent(c.remaining)?"true":undefined}>{money(c.remaining)}{overspent(c.remaining)&&<small className="block">Overspent</small>}</td></tr>)}</tbody></table></div>}
   {!summaryOnly&&data.outsideAgreement.entries>0&&<p className="aw-client-muted">Recorded spend outside agreement cycles: {money(data.outsideAgreement.spent)} (not assigned to a monthly budget).</p>}
  </>}
 </section>;
}
