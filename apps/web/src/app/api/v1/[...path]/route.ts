import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const endpoints: Record<string, string[]> = {
  "health": ["GET"],
  "notes": ["GET","POST"],
  "messages": ["GET","POST"],
  "messages/users": ["GET"],
  "profile/avatar": ["GET","PUT","DELETE"],
  "notes/notebooks": ["GET","POST"],
  "asset-folders": ["GET","POST"],
  "finance/proof-intent": ["POST"],
  "finance/proof-confirm": ["POST"],
  "search": ["GET"],
  "reports/overview": ["GET"],
  "reports/client-delivery": ["GET"],
  // Permit the lead dashboard and its filtered CSV export.
  "reports/leads": ["GET"],
  "reports/leads/export": ["GET"],
  "notifications": ["GET"],
  "notifications/push-key": ["GET"],
  "notifications/push-subscription": ["POST","DELETE"],
  "notifications/read-all": ["POST"],
  "founders": ["GET","POST"],
  "founders/eligible-staff": ["GET"],
  "company-settings": ["GET","PUT"],
  "billing-defaults": ["GET"],
  "company-settings/billing": ["PUT"],
  "auth/login": ["POST"],
  "auth/change-password": ["POST"],
  "auth/refresh": ["POST"],
  "auth/logout": ["POST"],
  "me": ["GET"],
  "users": ["GET", "POST"],
  "approval-policies": ["GET"],
  "approvals": ["GET", "POST"],
  "finance/account-owners": ["GET"],
  "finance/account-options": ["GET"],
  "finance/accounts": ["GET","POST"],
  "finance/account-corrections": ["POST"],
  "finance/account-history": ["GET"],
  "finance/unassigned": ["GET"],
  "finance/account-links": ["POST"],
  "finance/client-funds": ["GET","POST"],
  "finance/client-funds/history": ["GET"],
  "finance/transfers": ["GET","POST"],
  "finance/reconciliations": ["POST"],
  "finance/cycle-balance": ["GET"],
  "finance/cycle-state": ["GET"],
  "finance/cycle-confirmation": ["GET"],
  "finance/cycle-close-simple": ["POST"],
  "finance/cycle-review": ["GET"],
  "finance/cycle-close": ["POST"],
  "finance/reversals": ["POST"],
  "finance/category-summary": ["GET"],
  "finance/personal-entries/accounts": ["GET"],
  "finance/activity": ["GET"],
  "finance/activity/export": ["GET"],
  "finance/total-expenses": ["GET"],
  "finance/total-expenses/summary": ["GET"],
  "finance/total-expenses/export": ["GET"],
  "finance/register": ["GET"],
  "finance/register/export": ["GET"],
  "finance/categories": ["GET", "POST"],
  "finance/internal-settlements/founders": ["GET"],
  // A founder must be able to read incoming and outgoing settlement history.
  "finance/internal-settlements/mine": ["GET"],
  "finance/internal-settlements/all": ["GET"],
  "finance/client-ad-spend/mine": ["GET"],
  "finance/internal-settlements": ["POST"],
  "salary/people": ["GET"],
  "salary/accounts": ["GET","POST"],
  "salary/credits": ["GET"],
  "salary/payments": ["GET","POST"],
  "salary/summary": ["GET"],
  "finance/entries": ["GET", "POST"],
  "finance/expenses/mine": ["POST"],
  "finance/assignees": ["GET"],
  "finance/meta-ad-clients": ["GET"],
  "finance/meta-ads-distribution": ["GET"],
  "finance/summary": ["GET"],
  "finance/recurring-income": ["GET"],
  "finance/export": ["GET"],
  "finance/report-breakdown": ["GET"],
  "finance/report-breakdown/export": ["GET"],
  "leads": ["GET","POST"],
  "leads/bulk-delete": ["POST"],
  "leads/metrics": ["GET"],
  "leads/whatsapp-intake": ["GET","POST"],
  "leads/follow-ups": ["GET"],
  "leads/follow-ups/today": ["GET"],
  "leads/meetings/today": ["GET"],
  "leads/meetings": ["GET"],
  "leads/meetings/history": ["GET"],
  "leads/meetings/completed": ["GET"],
  "leads/meetings/conflicts": ["GET"],
  "clients": ["GET","POST"],
  "review-cards": ["GET","POST"],
  "assets": ["GET"],
  "projects": ["GET","POST"],
  "projects/assignees": ["GET"],
  "tasks": ["GET","POST"],
  "content": ["GET","POST"],
  "invoices": ["GET","POST"],
  "quotations": ["GET","POST"],
  "quotations/draft": ["GET","PUT","DELETE"],
  "agreements/draft": ["GET","PUT","DELETE"],
  "quotations/contacts": ["GET"],
  "agreements": ["GET","POST"],
  "invoices/receivables": ["GET"],
  "payments": ["GET","POST"],
  "billing-schedules": ["GET","POST"],
  "profitability/report": ["GET"],
  "profitability/export": ["GET"],
  "profitability/expenses": ["GET"],
  "profitability/recognitions": ["GET","POST"],
  "content/staff": ["GET"],
  "tasks/team": ["GET"],
  "tasks/history": ["GET"],
  "task-recurrences": ["GET","POST"],
  "assets/upload-intent": ["POST"],
  "assets/confirm": ["POST"],
  "leads/duplicates": ["GET"],
  "leads/assignees": ["GET"],
  "leads/import": ["POST"],
  "leads/export": ["GET"],
};
const folderArchivePattern=/^asset-folders\/[0-9a-fA-F-]{36}\/download$/;
const folderDetailPattern=/^asset-folders\/[0-9a-fA-F-]{36}$/;
const financePersonalEntryPattern=/^finance\/personal-entries\/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\/(?:summary|activity(?:\/export)?)$/;
const financeProofPattern=/^finance\/entries\/[0-9a-fA-F-]{36}\/proof$/;
const assetOrganizePattern=/^assets\/[0-9a-fA-F-]{36}\/organize$/;
const messageReadPattern=/^messages\/read\/[0-9a-fA-F-]{36}$/;
const messageNotePattern=/^messages\/[0-9a-fA-F-]{36}\/note$/;
const messageSavePattern=/^messages\/[0-9a-fA-F-]{36}\/save-note$/;
const noteDetailPattern=/^notes\/[0-9a-fA-F-]{36}$/;
const notebookDetailPattern=/^notes\/notebooks\/[0-9a-fA-F-]{36}$/;
const noteMetadataPattern=/^notes\/[0-9a-fA-F-]{36}\/metadata$/;
const noteRestorePattern=/^notes\/[0-9a-fA-F-]{36}\/restore$/;
const notePermanentPattern=/^notes\/[0-9a-fA-F-]{36}\/permanent$/;
const notificationReadPattern=/^notifications\/[0-9a-fA-F-]{36}\/read$/;
const founderDetailPattern=/^founders\/[0-9a-fA-F-]{36}$/;
const financeCategoryDetailPattern = /^finance\/categories\/[0-9a-fA-F-]{36}$/;
const financeEntryDetailPattern = /^finance\/entries\/[0-9a-fA-F-]{36}$/;
const financeSettlementVoidPattern = /^finance\/internal-settlements\/[0-9a-fA-F-]{36}\/void$/;
const financeCategoryStatusPattern = /^finance\/categories\/[0-9a-fA-F-]{36}\/status$/;
const policyPattern = /^approval-policies\/(GENERAL|FINANCE|CONTENT|DELIVERABLE)$/;
const approvalPattern = /^approvals\/[0-9a-fA-F-]{36}$/;
const decisionPattern = /^approvals\/[0-9a-fA-F-]{36}\/(decision|cancel)$/;
const profitExpensePattern=/^profitability\/expenses\/[0-9a-fA-F-]{36}\/allocations$/;
const profitReversePattern=/^profitability\/recognitions\/[0-9a-fA-F-]{36}\/reverse$/;
const agreementDetailPattern=/^agreements\/[0-9a-fA-F-]{36}$/;
const quotationDetailPattern=/^quotations\/[0-9a-fA-F-]{36}$/;
const invoiceDetailPattern=/^invoices\/[0-9a-fA-F-]{36}$/;
const invoiceActionPattern=/^invoices\/[0-9a-fA-F-]{36}\/(issue|void)$/;
const invoicePdfPattern=/^invoices\/[0-9a-fA-F-]{36}\/pdf$/;
const paymentActionPattern=/^payments\/[0-9a-fA-F-]{36}\/(verify|reject)$/;
const billingSchedulePattern=/^billing-schedules\/[0-9a-fA-F-]{36}$/;
const contentDetailPattern=/^content\/[0-9a-fA-F-]{36}$/;
const contentActionPattern=/^content\/[0-9a-fA-F-]{36}\/(submit|schedule|publish|cancel)$/;
const taskDetailPattern=/^tasks\/[0-9a-fA-F-]{36}$/;
const taskEditPattern=/^tasks\/[0-9a-fA-F-]{36}\/edit$/;
const taskActionPattern=/^tasks\/[0-9a-fA-F-]{36}\/(assignees|checklist|comments)$/;
const taskChecklistItemPattern=/^tasks\/[0-9a-fA-F-]{36}\/checklist\/[0-9a-fA-F-]{36}$/;
const taskRecurrencePattern=/^task-recurrences\/[0-9a-fA-F-]{36}$/;
const projectDetailPattern = /^projects\/[0-9a-fA-F-]{36}$/;
const projectChildrenPattern = /^projects\/[0-9a-fA-F-]{36}\/(members|milestones|deliverables)$/;
const projectMemberRemovePattern = /^projects\/[0-9a-fA-F-]{36}\/members\/[0-9a-fA-F-]{36}\/remove$/;
const projectMilestonePattern = /^projects\/[0-9a-fA-F-]{36}\/milestones\/[0-9a-fA-F-]{36}$/;
const projectDeliverablePattern = /^projects\/[0-9a-fA-F-]{36}\/deliverables\/[0-9a-fA-F-]{36}$/;
const projectDeliverableSubmitPattern = /^projects\/[0-9a-fA-F-]{36}\/deliverables\/[0-9a-fA-F-]{36}\/submit$/;
const clientDetailPattern = /^clients\/[0-9a-fA-F-]{36}$/;
const clientAdBudgetPattern = /^clients\/[0-9a-fA-F-]{36}\/ad-budget-spent$/;
const clientWorkCyclesPattern = /^clients\/[0-9a-fA-F-]{36}\/cycles$/;
const clientWorkCycleDetailPattern = /^clients\/[0-9a-fA-F-]{36}\/cycles\/(?:[0-9a-fA-F-]{36}|unassigned)$/;
const clientOverviewPattern = /^clients\/[0-9a-fA-F-]{36}\/overview$/;
const clientManagementPattern = /^clients\/[0-9a-fA-F-]{36}\/(renew|services)$/;
const clientEndAgreementPattern = /^clients\/[0-9a-fA-F-]{36}\/end-agreement$/;
// Allow only the client-scoped video readiness read and weekly update routes.
const clientVideoReadinessPattern = /^clients\/[0-9a-fA-F-]{36}\/video-readiness$/;
const clientVideoWeekPattern = /^clients\/[0-9a-fA-F-]{36}\/video-readiness\/(?:[1-9]|[12][0-9]|3[0-6])$/;
const clientInfluencerShootPattern = /^clients\/[0-9a-fA-F-]{36}\/influencer-shoot$/;
const clientInfluencerCyclePattern = /^clients\/[0-9a-fA-F-]{36}\/influencer-shoot\/[0-9]{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12][0-9]|3[01])$/;
const clientPostReadinessPattern = /^clients\/[0-9a-fA-F-]{36}\/post-readiness$/;
const clientPostWeekPattern = /^clients\/[0-9a-fA-F-]{36}\/post-readiness\/(?:[1-9]|[12][0-9]|3[0-6])$/;
const clientChildrenPattern = /^clients\/[0-9a-fA-F-]{36}\/contacts$/;
const clientConvertPattern = /^leads\/[0-9a-fA-F-]{36}\/convert$/;
const assetIdPattern = /^assets\/[0-9a-fA-F-]{36}$/;
const assetActionPattern = /^assets\/[0-9a-fA-F-]{36}\/(authorized-download|link|archive)$/;
const leadDetailPattern = /^leads\/[0-9a-fA-F-]{36}$/;
const leadAssignPattern = /^leads\/[0-9a-fA-F-]{36}\/assign$/;
const leadNotesPattern = /^leads\/[0-9a-fA-F-]{36}\/notes$/;
const leadMeetingDiscoveryPattern = /^leads\/[0-9a-fA-F-]{36}\/meeting-discovery$/;
const leadStageNotePattern = /^leads\/[0-9a-fA-F-]{36}\/stage-note$/;
const leadDuplicateReviewPattern = /^leads\/duplicates\/[0-9a-fA-F-]{36}\/review$/;
const userActionPattern = /^users\/[0-9a-fA-F-]{36}\/(reset-password|disable|role)$/;

function permitted(path: string, method: string): boolean {
  const salaryBits=path.split("/");
  if(salaryBits.length===4&&salaryBits[0]==="salary"&&salaryBits[1]==="accounts"&&/^[0-9a-fA-F-]{36}$/.test(salaryBits[2])){
    if(salaryBits[3]==="credits")return method==="POST";
    if(salaryBits[3]==="status")return method==="PUT";
  }
  if(salaryBits.length===4&&salaryBits[0]==="salary"&&salaryBits[1]==="payments"&&/^[0-9a-fA-F-]{36}$/.test(salaryBits[2])&&salaryBits[3]==="void")return method==="POST";
  if(path.startsWith("review-cards/public/")){
    const parts=path.split("/");
    if(parts.length===3 && /^[a-f0-9]{32}$/.test(parts[2]))return method==="GET";
    return parts.length===4 && /^[a-f0-9]{32}$/.test(parts[2]) && ["draft","click","scan"].includes(parts[3]) && method==="POST";
  }
  if(path.startsWith("review-cards/") && path.split("/").length===2 && /^[0-9a-fA-F-]{36}$/.test(path.split("/")[1]))return ["PUT","DELETE"].includes(method);
  if(messageReadPattern.test(path))return method==="POST";
  if(messageNotePattern.test(path))return method==="GET";
  if(messageSavePattern.test(path))return method==="POST";
  if(financePersonalEntryPattern.test(path))return method==="GET";
  if(financeProofPattern.test(path))return method==="GET";
  if(/^finance\/entries\/[0-9a-fA-F-]{36}\/edit$/.test(path))return method==="GET";
  if(folderArchivePattern.test(path))return method==="POST";
  if(folderDetailPattern.test(path))return ["PUT","DELETE"].includes(method);
  if(assetOrganizePattern.test(path))return method==="POST";
  if(noteDetailPattern.test(path))return ["GET","PUT","DELETE"].includes(method);
  if(notebookDetailPattern.test(path))return ["PUT","DELETE"].includes(method);
  if(noteMetadataPattern.test(path))return method==="PUT";
  if(noteRestorePattern.test(path))return method==="POST";
  if(notePermanentPattern.test(path))return method==="DELETE";
  if(notificationReadPattern.test(path))return method==="POST";
  if(founderDetailPattern.test(path))return method==="PUT";
  if(profitExpensePattern.test(path))return method==="PUT";
  if(profitReversePattern.test(path))return method==="POST";
  if(agreementDetailPattern.test(path))return method==="GET";
  if(quotationDetailPattern.test(path))return method==="GET";
  if(invoiceDetailPattern.test(path))return ["GET","PUT"].includes(method);
  if(invoiceActionPattern.test(path))return method==="POST";
  if(invoicePdfPattern.test(path))return method==="GET";
  if(paymentActionPattern.test(path))return method==="POST";
  if(billingSchedulePattern.test(path))return method==="PUT";
  if(contentDetailPattern.test(path))return ["GET","PUT"].includes(method);
  if(contentActionPattern.test(path))return method==="POST";
  if(taskDetailPattern.test(path))return ["GET","PUT","DELETE"].includes(method);
  if(taskEditPattern.test(path))return method==="PUT";
  if(taskActionPattern.test(path))return path.endsWith("/assignees")?method==="PUT":method==="POST";
  if(taskChecklistItemPattern.test(path))return method==="PUT";
  if(taskRecurrencePattern.test(path))return method==="PUT";
  if (projectDetailPattern.test(path)) return ["GET","PUT"].includes(method);
  if (projectChildrenPattern.test(path)) return method==="POST";
  if (projectMemberRemovePattern.test(path)) return method==="POST";
  if (projectMilestonePattern.test(path)) return method==="PUT";
  if (projectDeliverablePattern.test(path)) return method==="PUT";
  if (projectDeliverableSubmitPattern.test(path)) return method==="POST";
  if (assetIdPattern.test(path)) return method==="GET";
  if (assetActionPattern.test(path)) return method==="POST";
  if (clientVideoReadinessPattern.test(path)) return method === "GET";
  if (clientVideoWeekPattern.test(path)) return method === "PUT";
  if (clientInfluencerShootPattern.test(path)) return method === "GET";
  if (clientInfluencerCyclePattern.test(path)) return method === "PUT";
  if (clientPostReadinessPattern.test(path)) return method === "GET";
  if (clientPostWeekPattern.test(path)) return method === "PUT";
  if (clientWorkCyclesPattern.test(path)) return method === "GET" || method === "POST";
  if (clientWorkCycleDetailPattern.test(path)) return method === "GET";
  if (clientOverviewPattern.test(path)) return method === "GET";
  if (clientAdBudgetPattern.test(path)) return method === "GET";
  if (clientManagementPattern.test(path)) return method === "POST";
  if (clientDetailPattern.test(path)) return ["GET","PUT"].includes(method);
  if (clientEndAgreementPattern.test(path)) return method === "POST";
  if (clientChildrenPattern.test(path)) return method === "POST";
  if (clientConvertPattern.test(path)) return method === "POST";
  if (leadDetailPattern.test(path)) return ["GET","PUT","DELETE"].includes(method);
  if (leadAssignPattern.test(path)) return method === "PUT";
  if (leadMeetingDiscoveryPattern.test(path)) return ["GET","PUT"].includes(method);
  if (leadStageNotePattern.test(path)) return method === "PUT";
  if (leadNotesPattern.test(path)||leadDuplicateReviewPattern.test(path)) return method === "POST";
  if (financeSettlementVoidPattern.test(path)) return method==="POST";
  if (financeCategoryDetailPattern.test(path)||financeEntryDetailPattern.test(path)) return ["PUT","DELETE"].includes(method);
  if (financeCategoryStatusPattern.test(path)) return method === "PUT";
  if (policyPattern.test(path)) return method === "PUT";
  if (approvalPattern.test(path)) return method === "GET";
  if (decisionPattern.test(path)) return method === "POST";
  if (userActionPattern.test(path)) {
    return (path.endsWith("/role") ? method === "PUT" : method === "POST");
  }
  return endpoints[path]?.includes(method) ?? false;
}

// Vercel gives each production/preview deployment a distinct verified host.
// Only trust platform-assigned *.vercel.app hosts and explicit frontend origins;
// never trust arbitrary Host or X-Forwarded-Host headers for CSRF validation.
function normalizeOrigin(value: string): string | null {
  try {
    const url = new URL(value.trim());
    if (url.username || url.password || url.search || url.hash || url.pathname !== "/") return null;
    const localHttp = url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname);
    return url.protocol === "https:" || localHttp ? url.origin : null;
  } catch {
    return null;
  }
}

function platformVercelOrigin(host: string | undefined): string | null {
  if (!host || !/^[a-z0-9-]+(?:[.][a-z0-9-]+)*[.]vercel[.]app$/.test(host)) return null;
  return "https://" + host;
}

async function proxy(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  const { path: parts } = await context.params;
  const path = parts.join("/");
  if (!permitted(path, request.method)) {
    return NextResponse.json({ error: { code: "NOT_FOUND", message: "Route not found" } }, { status: 404 });
  }

  const configuredOrigins = (process.env.WEB_ALLOWED_ORIGINS ??
    process.env.CORS_ALLOWED_ORIGINS ??
    "http://localhost:3000,http://127.0.0.1:3000")
    .split(",").map(normalizeOrigin).filter((value): value is string => value !== null);
  const allowedOrigins = new Set(configuredOrigins);
  if (process.env.VERCEL === "1") {
    for (const host of [process.env.VERCEL_URL, process.env.VERCEL_BRANCH_URL,
      process.env.VERCEL_PROJECT_PRODUCTION_URL]) {
      const vercelOrigin = platformVercelOrigin(host);
      if (vercelOrigin) allowedOrigins.add(vercelOrigin);
    }
  }
  const incomingOrigin = request.headers.get("origin");
  if (request.method !== "GET" && (!incomingOrigin || !allowedOrigins.has(incomingOrigin))) {
    return NextResponse.json({ error: { code: "ORIGIN_DENIED", message: "Untrusted request origin" } }, { status: 403 });
  }
  // The backend validates cookie-authenticated POSTs against its own CORS list.
  // Forward one configured canonical origin, not an alternate deployment alias.
  const upstreamOrigin = (process.env.CORS_ALLOWED_ORIGINS ?? "")
    .split(",").map(normalizeOrigin).find((value) => value !== null) ?? configuredOrigins[0];
  if (!upstreamOrigin) {
    return NextResponse.json({ error: { code: "ORIGIN_CONFIG_ERROR", message: "Frontend origin configuration is missing" } }, { status: 503 });
  }

  const base = process.env.API_INTERNAL_URL ?? "http://127.0.0.1:4000";
  const url = new URL("/api/v1/" + path, base);
  if(financePersonalEntryPattern.test(path)){
    for(const key of ["from","to","type","status","page","limit","q"]){const value=request.nextUrl.searchParams.get(key);if(value!==null)url.searchParams.set(key,value);}
  }
  if(["finance/cycle-balance","finance/recurring-income","finance/entries","finance/export","finance/summary","finance/internal-settlements/mine","finance/internal-settlements/all","finance/client-ad-spend/mine","finance/activity","finance/activity/export","finance/total-expenses","finance/total-expenses/summary","finance/total-expenses/export","finance/register","finance/register/export","finance/category-summary","finance/accounts","finance/account-history","finance/unassigned","finance/client-funds","finance/client-funds/history","finance/transfers","finance/cycle-review"].includes(path)){
    for(const key of ["from","to","view","scope","funding","kind","type","status","categoryId","accountId","clientId","page","limit","q"]){const value=request.nextUrl.searchParams.get(key);if(value!==null)url.searchParams.set(key,value);}
  }
  if (path === "approvals" || ["finance/entries","finance/summary","finance/export","finance/meta-ads-distribution"].includes(path)) {
    const view = request.nextUrl.searchParams.get("view");
    if (view && (path==="approvals"?["mine","queue","history"]:["mine","all"]).includes(view)) url.searchParams.set("view", view);
  }
  // Finance registers and CSV exports use a distinct client-funded Meta Ads
  // scope. Dropping this parameter silently returns agency-only entries even
  // while the summary correctly reports client ad spend. Forward only valid
  // server-supported values; the backend still enforces per-user access.
  if (path==="finance/entries" || path==="finance/export") {
    const scope = request.nextUrl.searchParams.get("scope");
    if (scope && ["agency","client_ads","meta_ads"].includes(scope)) url.searchParams.set("scope",scope);
  }
  if(path==="notes"&&request.nextUrl.searchParams.get("trash")==="true")url.searchParams.set("trash","true");
  if(noteDetailPattern.test(path)&&request.method==="DELETE"){
    const version=request.nextUrl.searchParams.get("version");
    if(version!==null)url.searchParams.set("version",version);
  }
  if(path==="messages"){
    const peer=request.nextUrl.searchParams.get("with");
    if(peer && /^[0-9a-fA-F-]{36}$/.test(peer))url.searchParams.set("with",peer);
  }
  if(path==="search"){
    const q=request.nextUrl.searchParams.get("q");
    if(q!==null)url.searchParams.set("q",q);
  }
  if(["quotations","agreements","quotations/contacts"].includes(path)){
    for(const key of ["q","page","limit","from","to","status","mode","sort","relatedTo"]){const value=request.nextUrl.searchParams.get(key);if(value!==null)url.searchParams.set(key,value);}
  }
  if(path==="reports/client-delivery"&&request.nextUrl.searchParams.get("fresh")==="1")url.searchParams.set("fresh","1");
  if(path==="reports/overview"){
    for(const key of ["from","to"]){
      const v=request.nextUrl.searchParams.get(key);
      if(v!==null)url.searchParams.set(key,v);
    }
  }
  // Preserve cohort and filter parameters for the lead analytics API.
  if(path==="reports/leads"||path==="reports/leads/export"){
    for(const key of ["from","to","source","stage","assignedToId","businessType","location","q","page","limit"]){
      const v=request.nextUrl.searchParams.get(key);
      if(v!==null)url.searchParams.set(key,v);
    }
  }
  // Preserve the validated drill-down filters through the Next.js gateway.
  // The backend still validates kind, dates, search and pagination.
  // The Meta Ads dashboard must receive the same view and inclusive DATE
  // range as the ledger. The API owns permission and date validation.
  if(path==="finance/meta-ads-distribution"){
    for(const key of ["from","to"]){
      const value=request.nextUrl.searchParams.get(key);
      if(value!==null)url.searchParams.set(key,value);
    }
  }
  if(path==="finance/report-breakdown"||path==="finance/report-breakdown/export"){
    for(const key of ["kind","from","to","q","page","limit","day","personId","categoryId"]){
      const v=request.nextUrl.searchParams.get(key);
      if(v!==null)url.searchParams.set(key,v);
    }
  }
  if(path==="notifications"){
    for(const key of ["unread","limit"]){
      const v=request.nextUrl.searchParams.get(key);
      if(v!==null)url.searchParams.set(key,v);
    }
  }
  if (path === "asset-folders") {
    const parentId=request.nextUrl.searchParams.get("parentId");
    if(parentId!==null)url.searchParams.set("parentId",parentId);
  }
  if (path === "assets") {
    for (const key of ["q","clientId","status","cursor","limit","folderId","sort","direction"]) {
      const value=request.nextUrl.searchParams.get(key);
      if(value!==null)url.searchParams.set(key,value);
    }
  }
  if(["profitability/report","profitability/export","profitability/expenses"].includes(path)){
    for(const key of ["from","to","clientId"]){
      const v=request.nextUrl.searchParams.get(key);
      if(v!==null)url.searchParams.set(key,v);
    }
  }
  if(path==="profitability/recognitions"){
    const id=request.nextUrl.searchParams.get("clientId");
    if(id!==null)url.searchParams.set("clientId",id);
  }
  if(path==="invoices"){
    for(const key of ["clientId","status","limit","cursor"]){
      const v=request.nextUrl.searchParams.get(key);
      if(v!==null)url.searchParams.set(key,v);
    }
  }
  if(path==="payments"){
    const v=request.nextUrl.searchParams.get("clientId");
    if(v!==null)url.searchParams.set("clientId",v);
  }
  if (path === "content") {
    for (const key of ["clientId","ownerId","status","platform","start","end","q","limit","cursor"]) {
      const value=request.nextUrl.searchParams.get(key);
      if(value!==null)url.searchParams.set(key,value);
    }
  }
  if (path === "tasks") {
    for(const key of ["view","status","projectId","serviceId","q","cursor","limit"]){
      const v=request.nextUrl.searchParams.get(key);
      if(v!==null)url.searchParams.set(key,v);
    }
  }
  if (path === "projects") {
    for (const key of ["q","status","clientId","cursor","limit"]) {
      const value=request.nextUrl.searchParams.get(key);
      if(value!==null)url.searchParams.set(key,value);
    }
  }
  if (path === "salary/payments" || path === "salary/summary") {
    for(const key of ["from","to"]){const value=request.nextUrl.searchParams.get(key);if(value!==null)url.searchParams.set(key,value);}
  }
  if (clientVideoReadinessPattern.test(path) || clientPostReadinessPattern.test(path)) {
    const month = request.nextUrl.searchParams.get("month");
    if (month !== null) url.searchParams.set("month", month);
    const cycle=request.nextUrl.searchParams.get("workCycleId");if(cycle!==null)url.searchParams.set("workCycleId",cycle);
    const basis=request.nextUrl.searchParams.get("basis");if(basis!==null)url.searchParams.set("basis",basis);
  }
  if (path === "clients") {
    for (const key of ["status","section","q","cursor","limit","sort","direction","workspace","expiring","health","managerId"]) {
      const value=request.nextUrl.searchParams.get(key);
      if(value!==null)url.searchParams.set(key,value);
    }
  }
  if(path==="leads/follow-ups"){
    for(const key of ["cursor","limit","view","q","temperature","from","to","month"]){
      const value=request.nextUrl.searchParams.get(key);
      if(value!==null)url.searchParams.set(key,value);
    }
  }
  if(path==="leads/meetings/completed"){
    for(const key of ["cursor","limit","q","from","to"]){
      const value=request.nextUrl.searchParams.get(key);
      if(value!==null)url.searchParams.set(key,value);
    }
  }
  if(path==="leads/meetings"||path==="leads/meetings/history"){
    for(const key of ["cursor","limit","view","q","temperature","type","from","to","month"]){
      const value=request.nextUrl.searchParams.get(key);
      if(value!==null)url.searchParams.set(key,value);
    }
  }
  if(leadMeetingDiscoveryPattern.test(path)){
    const scheduledAt=request.nextUrl.searchParams.get("scheduledAt");if(scheduledAt!==null)url.searchParams.set("scheduledAt",scheduledAt);
  }
  if(path==="leads/meetings/conflicts"){
    for(const key of ["id","on","time","duration"]){const value=request.nextUrl.searchParams.get(key);if(value!==null)url.searchParams.set(key,value);}
  }
  if(path==="leads/meetings/today"){
    const date=request.nextUrl.searchParams.get("date");
    if(date!==null)url.searchParams.set("date",date);
  }
  if(path==="leads/follow-ups/today"){
    const date=request.nextUrl.searchParams.get("date");
    if(date!==null)url.searchParams.set("date",date);
  }
  if (path === "leads") {
    for (const key of ["stage","source","assignedToId","q","cursor","limit","sort","direction","cycle","temperature"]) {
      const value=request.nextUrl.searchParams.get(key);
      if(value!==null)url.searchParams.set(key,value);
    }
  }
  if(path==="leads/metrics"||path==="leads/export"){
    const cycle=request.nextUrl.searchParams.get("cycle");
    if(cycle!==null)url.searchParams.set("cycle",cycle);
  }
  const headers = new Headers({ "accept": "application/json", "origin": upstreamOrigin });
  const authorization = request.headers.get("authorization");
  const cookie = request.headers.get("cookie");
  if (authorization) headers.set("authorization", authorization);
  if (cookie) headers.set("cookie", cookie);

  let body: ArrayBuffer | undefined;
  if (request.method !== "GET") {
    if (!request.headers.get("content-type")?.startsWith("application/json") && path !== "auth/logout" && path !== "auth/refresh" && request.method !== "DELETE" && !path.endsWith("/cancel")) {
      return NextResponse.json({ error: { code: "UNSUPPORTED_MEDIA_TYPE", message: "JSON required" } }, { status: 415 });
    }
    body = await request.arrayBuffer();
    if (body.byteLength > 131072) {
      return NextResponse.json({ error: { code: "PAYLOAD_TOO_LARGE", message: "Request too large" } }, { status: 413 });
    }
    if (body.byteLength) headers.set("content-type", "application/json");
  }

  try {
    const upstreamStarted=performance.now();
    const response = await fetch(url, {
      method: request.method, headers, body,
      cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(folderArchivePattern.test(path)?55000:12000),
    });
    // The Render free backend may lag Vercel because automatic deployment is disabled.
    if(response.status===404&&(path==="reports/leads"||path==="reports/leads/export")){
      const payload=await response.clone().json().catch(()=>null) as
        {error?:{code?:string;message?:string};meta?:{requestId?:string}} | null;
      if(payload?.error?.code==="NOT_FOUND"&&payload.error.message==="Route not found"&&
        typeof payload.meta?.requestId==="string"){
        return NextResponse.json({error:{code:"LEAD_REPORT_API_NOT_DEPLOYED",
          message:"Lead analytics is not available on the deployed API. Deploy the latest main branch of digimarket-api on Render."}},
          {status:503,headers:{"Cache-Control":"no-store"}});
      }
    }
    // A new web deployment can point at a stale Render API. Its fallback 404
    // includes meta.requestId, unlike an actual missing note. Report the
    // deployment mismatch instead of misleading users with "Route not found".
    if (response.status===404 && (path==="notes" || noteDetailPattern.test(path)
      || path==="finance/cycle-state" || path==="finance/cycle-confirmation" || path==="finance/cycle-close-simple" || path==="finance/recurring-income" || path==="finance/assignees" || path==="finance/cycle-balance" || path==="finance/internal-settlements/mine" || path==="finance/internal-settlements/all" || path==="finance/client-ad-spend/mine" || path==="finance/expenses/mine"
      || path==="finance/personal-entries/accounts" || financePersonalEntryPattern.test(path) || financeEntryDetailPattern.test(path))) {
      const payload=await response.clone().json().catch(()=>null) as
        {error?:{code?:string;message?:string};meta?:{requestId?:string}} | null;
      if(payload?.error?.code==="NOT_FOUND" && payload.error.message==="Route not found"
        && typeof payload.meta?.requestId==="string"){
        const financePath=path.startsWith("finance/");
        return NextResponse.json({error:{code:financePath?"FINANCE_API_NOT_DEPLOYED":"NOTES_API_NOT_DEPLOYED",
          message:financePath
            ?"The deployed Render API is missing this Finance route. Deploy the current main branch of digimarket-api on Render."
            :"Notes is not available on the deployed API. Deploy the latest main branch on Render and apply the database migrations."}},
          {status:503,headers:{"Cache-Control":"no-store"}});
      }
    }
    const responseHeaders = new Headers({ "Cache-Control": "no-store" });
    const requestId=response.headers.get("x-request-id");
    if(requestId)responseHeaders.set("x-request-id",requestId);
    const contentType = response.headers.get("content-type");
    if (contentType?.startsWith("application/json")) responseHeaders.set("content-type", "application/json");
    if (folderArchivePattern.test(path) && contentType?.startsWith("application/zip")){
      responseHeaders.set("content-type","application/zip");
      const disposition=response.headers.get("content-disposition");
      if(disposition)responseHeaders.set("content-disposition",disposition);
    }
    for (const value of response.headers.getSetCookie()) responseHeaders.append("set-cookie", value);
    const payload=response.status===204?null:await response.arrayBuffer();
    responseHeaders.set("Server-Timing","upstream;dur="+Math.round(performance.now()-upstreamStarted));
    return new NextResponse(payload, {status:response.status,headers:responseHeaders});
  } catch {
    return NextResponse.json({ error: { code: "UPSTREAM_UNAVAILABLE", message: "Service temporarily unavailable" } }, { status: 503 });
  }
}

export const GET = proxy;
export const POST = proxy;
export const PUT = proxy;
export const DELETE = proxy;
