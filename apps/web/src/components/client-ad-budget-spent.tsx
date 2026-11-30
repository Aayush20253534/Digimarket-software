"use client";
import {useCallback,useEffect,useState} from "react";
import {RefreshCw,Wallet} from "lucide-react";
import Link from "next/link";
import {useAuth} from "@/components/auth-provider";
import {Spinner} from "@/components/ui";

type Totals={spent:string;pending:string;entries:number};
type Cycle=Totals&{from:string;to:string;budget:string|null;remaining:string|null;agreementStart:string};
type Report={today:string;agreementStartOn:string|null;cycles:Cycle[];outsideAgreement:Totals};
const money=(value:string|null)=>value===null?"Not set":new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR",minimumFractionDigits:2,maximumFractionDigits:2}).format(Number(value));
const date=(value:string)=>new Date(value+"T00:00:00Z").toLocaleDateString("en-IN",{day:"numeric",month:"short",year:"numeric",timeZone:"UTC"});

export function ClientAdBudgetSpent({clientId}:{clientId:string}){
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
 return <section className="aw-client-panel space-y-5" aria-label="Ad Budget Spent">
  <div className="aw-client-panel-heading"><div><h2 className="flex items-center gap-2"><Wallet size={21}/>Ad Budget Spent</h2><p>Actual recorded Meta Ads expenses, grouped by this client's agreement dates, not the agency finance cycle.</p></div><button type="button" className="aw-client-btn" onClick={()=>void load()} disabled={loading}><RefreshCw size={16}/> Refresh</button></div>
  {loading&&<Spinner label="Loading client ad budget…"/>}
  {error&&<p role="alert" className="aw-client-muted">{error}</p>}
  {data&&<>
   {!data.agreementStartOn&&<p className="aw-client-muted">Set the agreement start date in the Agreement tab to enable monthly reporting.</p>}
   {current&&<div className="aw-client-metrics">
    <div className="aw-client-stat"><span>Current cycle</span><strong>{date(current.from)} – {date(current.to)}</strong></div>
    <div className="aw-client-stat"><span>Agreed ad budget</span><strong>{money(current.budget)}</strong></div>
    <div className="aw-client-stat"><span>Actual spent</span><strong>{money(current.spent)}</strong></div>
    <div className="aw-client-stat"><span>Remaining budget</span><strong>{money(current.remaining)}</strong></div>
   </div>}
   {data.cycles.length>0&&<div className="overflow-x-auto"><table className="aw-client-table w-full" aria-label="Monthly ad spend by agreement cycle"><thead><tr><th>Agreement cycle</th><th>Ad budget</th><th>Actual spent</th><th>Remaining</th><th>Pending</th></tr></thead><tbody>{data.cycles.map(c=><tr key={c.from}><td>{date(c.from)} – {date(c.to)}{current?.from===c.from&&<small className="block">Current cycle</small>}</td><td>{money(c.budget)}</td><td>{money(c.spent)}</td><td>{money(c.remaining)}</td><td>{money(c.pending)}</td></tr>)}</tbody></table></div>}
   {data.cycles.length===0&&<p className="aw-client-muted">No agreement cycles to display yet.</p>}
   {data.outsideAgreement.entries>0&&<p className="aw-client-muted">Outside recorded agreement periods: {money(data.outsideAgreement.spent)} spent, {money(data.outsideAgreement.pending)} pending. These entries are not assigned to a monthly budget.</p>}
   <p className="aw-client-muted">Actual spend includes posted Meta Ads expenses and signed reversals. Pending expenses are shown separately. Remaining is the agreed monthly budget less posted spend, not the client's cash balance. Historical budget terms use recorded renewals; earlier unrecorded changes cannot be reconstructed.</p>
  </>}
  <Link className="aw-client-btn" href="/app/finance/ads">Open Meta Ads register</Link>
 </section>;
}
