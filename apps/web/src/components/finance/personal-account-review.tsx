"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/components/auth-provider";
import { Notice, Spinner } from "@/components/ui";
import { ActivityRegister } from "./activity";
import { money, useFinanceWindow } from "./shared";
import type { TotalExpenseSummary } from "./total-expenses";

export type PersonalAccount = { id: string; displayName: string; loginId: string; status: string };
type Summary = TotalExpenseSummary & { pendingIncome: string; pendingExpense: string };

export function PersonalAccountPicker({selected,onChange,refresh}: {
  selected: PersonalAccount | null; onChange: (account: PersonalAccount | null) => void; refresh: number;
}) {
  const {session,request}=useAuth();
  const [accounts,setAccounts]=useState<PersonalAccount[]|null>(null);
  const [error,setError]=useState("");
  const ownId=session?.identity.userId;
  useEffect(()=>{
    if(!ownId)return;
    let active=true;
    setError("");
    void request<PersonalAccount[]>("/finance/personal-entries/accounts",{cache:"reload"}).then(result=>{
      if(active)setAccounts(result);
    }).catch(e=>{if(active)setError(e instanceof Error?e.message:"Unable to load finance accounts.");});
    return()=>{active=false;};
  },[ownId,request,refresh]);
  return <div className="flex flex-wrap items-end gap-3 mt-3" aria-label="Personal account review">
    <label className="flex flex-col gap-1 text-sm font-medium">
      View personal entries for
      <select className="field min-w-56" aria-label="Personal finance account" value={selected?.id??ownId??""}
        disabled={!accounts} onChange={e=>onChange(e.target.value===ownId?null:accounts?.find(a=>a.id===e.target.value)??null)}>
        <option value={ownId??""}>My account</option>
        {accounts?.filter(a=>a.id!==ownId).map(a=><option key={a.id} value={a.id}>{a.displayName} ({a.loginId}){a.status==="ACTIVE"?"":" · "+a.status.toLowerCase()}</option>)}
      </select>
    </label>
    <span className="text-sm text-slate-400">{accounts?"Super-admin review · other accounts are read-only":"Loading accounts…"}</span>
    {error&&<Notice kind="error">{error}</Notice>}
  </div>;
}

export function PersonalAccountReview({account}:{account:PersonalAccount}) {
  const {request}=useAuth(),w=useFinanceWindow();
  const [summary,setSummary]=useState<Summary|null>(null),[error,setError]=useState("");
  useEffect(()=>{
    if(!w.ready)return;
    let active=true;
    setSummary(null);setError("");
    void request<Summary>("/finance/personal-entries/"+encodeURIComponent(account.id)+"/summary?"+w.query,{cache:"reload"})
      .then(result=>{if(active)setSummary(result);}).catch(e=>{if(active)setError(e instanceof Error?e.message:"Unable to load account totals.");});
    return()=>{active=false;};
  },[account.id,request,w.query,w.ready]);
  return <section className="space-y-4" aria-label="Account personal entries">
    <div className="fc-heading">
      <div><h2>{account.displayName} · Personal entries</h2><p className="text-sm text-slate-400">{account.loginId} · {w.period.from} to {w.period.to} · Read-only account review</p></div>
    </div>
    <Notice>Viewing this account does not change your login, agency totals, or the original entries. Salary expenses show funding attributable to this account; internal settlements are shown separately.</Notice>
    {error&&<Notice kind="error">{error}</Notice>}
    {!summary&&!error&&<Spinner label="Loading account totals…"/>}
    {summary&&<><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {([
        ["Posted income",summary.postedIncome],
        ["Posted total expenses",summary.postedTotalExpense],
        ["Operating net (before settlements)",summary.netOperatingMoney],
        ["Pending income",summary.pendingIncome],
        ["Pending expenses",summary.pendingExpense],
        ["Operating expenses",summary.breakdown.OTHER],
        ["Agency Meta Ads",summary.breakdown.SELF_ADS],
        ["Client Meta Ads",summary.breakdown.CLIENT_ADS],
        ["Salary funded",summary.breakdown.SALARY],
      ] as const).map(([label,value])=><article key={label} className="rounded-xl border border-slate-700/50 bg-slate-900/20 p-4"><p className="text-sm text-slate-400">{label}</p><strong className="block mt-2 text-xl">{money(value)}</strong></article>)}
    </div></>}
    <ActivityRegister personalAccountId={account.id}/>
  </section>;
}
