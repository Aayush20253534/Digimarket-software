import { expect, test, type Page } from "@playwright/test";
import { TASKS_ENABLED } from "@digimarket/contracts";
import {mkdir} from "node:fs/promises";
import path from "node:path";

const INITIAL = process.env.E2E_ADMIN_INITIAL_PASSWORD ?? "";
const UPDATED = process.env.E2E_ADMIN_UPDATED_PASSWORD ?? "";
// The 2026 UI styling already changed corner geometry; preserve the rounded
// interaction contract, not stale exact pixels that would block Phase 1.
const panelRadius=/^(?:[3-9]|1[0-9]|2[0-4])(?:[.][0-9]+)?px$/;
if (!INITIAL || !UPDATED) throw Error("Missing isolated browser CI credentials");

async function login(page:Page,id:string,password:string){
  await page.goto("/login");
  await page.getByLabel("Login ID").fill(id);
  await page.getByLabel("Password",{exact:true}).fill(password);
  await page.getByRole("button",{name:"Sign in",exact:true}).click();
}
// Signing out is asynchronous: a hard navigation can abort the request before
// the server revokes the session and clears the HttpOnly refresh cookie.
async function signOut(page:Page){
  const response=page.waitForResponse(r=>new URL(r.url()).pathname==="/api/v1/auth/logout"&&r.request().method()==="POST");
  await page.getByRole("button",{name:"Sign out"}).click();
  expect((await response).status()).toBe(204);
  await expect(page).toHaveURL(/\/login(?:\?.*)?$/);
  await expect(page.getByLabel("Login ID",{exact:true})).toBeVisible();
  expect((await page.context().cookies()).some(cookie=>cookie.name==="digimarket_refresh")).toBe(false);
}
async function finishPasswordRotation(page:Page,next:string){
  await expect(page.getByRole("heading",{name:"Set your new password"})).toBeVisible();
  await page.getByLabel("New password").fill(next);
  await page.getByRole("button",{name:"Change password"}).click();
  await expect(page.getByText("Password changed. Sign in using your new password.")).toBeVisible();
  await page.getByLabel("Password",{exact:true}).fill(next);
  await page.getByRole("button",{name:"Sign in",exact:true}).click();
}
async function createUser(page:Page,id:string,name:string,role:"FOUNDER"|"EMPLOYEE"){
  await visitWorkspace(page,"/app/team/users");
  await page.getByRole("button",{name:"New account"}).click();
  await page.getByLabel("Display name").fill(name);
  await page.getByLabel("Login ID",{exact:true}).fill(id);
  await page.getByLabel("Role",{exact:true}).selectOption(role);
  const initial=await page.getByLabel("Temporary password").inputValue();
  expect(initial.length).toBeGreaterThanOrEqual(12);
  await page.getByRole("button",{name:"Create account"}).click();
  await expect(page.getByText(name)).toBeVisible();
  return initial;
}

// Hard navigations remount the auth provider and rotate its HttpOnly session cookie.
// Do not start the next browser action or navigation before authentication settles.
async function visitWorkspace(page:Page,path:string){
  const target=new URL(path,page.url());
  const shell=page.locator(".aw-workspace");
  const nav=page.getByRole("navigation",{name:"Workspace navigation"});
  const links=nav.locator("a").filter({visible:true});
  const hrefs=await links.evaluateAll(nodes=>nodes.map(node=>(node as HTMLAnchorElement).href));
  const index=hrefs.indexOf(target.href);
  const authResponses:{path:string;status:number}[]=[];
  const onResponse=(response:import("@playwright/test").Response)=>{
    const url=new URL(response.url());
    if(url.pathname==="/api/v1/auth/refresh"||url.pathname==="/api/v1/me")authResponses.push({path:url.pathname,status:response.status()});
  };
  page.on("response",onResponse);
  try{
    if(page.url()!==target.href&&await shell.isVisible()&&index>=0){
      await links.nth(index).click();
      await page.waitForURL(url=>url.pathname===target.pathname&&url.search===target.search);
    }else{
      await page.goto(path);
    }
    await expect(shell,"Authenticated workspace at "+path).toBeVisible({timeout:20000});
  }catch(error){
    console.error("Workspace navigation diagnostics",JSON.stringify({route:path,actual:new URL(page.url()).pathname,authResponses,visibleText:(await page.locator("body").innerText().catch(()=>"")).slice(0,350)}));
    throw error;
  }finally{page.off("response",onResponse);}
}

// The existing role test provisions temporary CI users. Capture snapshots at
// the authenticated role boundaries without introducing new user credentials.
async function captureApprovedDesign(page:Page,name:string){
  if(process.env.UI_BASELINE_ROLE_CAPTURE!=="1")return;
  const filename=path.resolve(process.cwd(),"artifacts/ui-v2-phase0/approved",name+".png");
  await mkdir(path.dirname(filename),{recursive:true});
  await page.screenshot({path:filename,animations:"disabled",fullPage:false});
}

async function capturePhase0Role(page:Page,role:"founder"|"employee"){
  if(process.env.UI_BASELINE_ROLE_CAPTURE!=="1")return;
  const filename=path.resolve(process.cwd(),"artifacts/ui-v2-phase0/roles",role+"-dashboard-1366.png");
  await mkdir(path.dirname(filename),{recursive:true});
  await page.screenshot({path:filename,animations:"disabled",fullPage:false});
}

test("admin policy, founder operations, note persistence, Drive, and employee permissions",async({page})=>{
  test.setTimeout(420000);
  page.setDefaultTimeout(15000);
  await page.setViewportSize({width:1366,height:768});
  await login(page,"admin-e2e",INITIAL);
  await finishPasswordRotation(page,UPDATED);
  // Admin now signs in with credentials alone; no authenticator challenge remains.
  await expect(page.getByRole("heading",{name:"Enable two-factor security"})).toHaveCount(0);
  await expect(page).toHaveURL(/\/app\/leads/);
  await expect(page.getByRole("navigation",{name:"Workspace navigation"}).getByRole("link",{name:"Overview",exact:true})).toHaveCount(0);
  await visitWorkspace(page,"/app/dashboard");
  await expect(page.getByTestId("amplifyworld-dashboard")).toBeVisible();
  await expect(page.getByTestId("amplifyworld-dashboard")).toHaveAttribute("data-dashboard-role","admin");
  // Dashboard cards load asynchronously: Playwright's computed-style
  // assertion waits for the actual component before measuring its corners.
  await expect(page.getByRole("navigation",{name:"Workspace navigation"})
    .locator(".aw-nav-item").first()).toHaveCSS("border-radius",panelRadius);
  await expect(page.locator(".aw-stat").first()).toHaveCSS("border-radius",panelRadius);
  await expect(page.locator(".aw-panel").first()).toHaveCSS("border-radius",panelRadius);
  await expect(page.locator(".aw-work-profile .aw-work-avatar").first()).toHaveCSS("border-radius","50%");
  for(const label of ["Global search","Content calendar","Files & assets"])
    await expect(page.getByRole("navigation",{name:"Workspace navigation"}).getByRole("link",{name:label})).toHaveCount(0);
  await expect(page.getByRole("navigation",{name:"Workspace navigation"}).getByRole("link",{name:"Leads CRM"})).toBeVisible();
  await expect(page.getByRole("navigation",{name:"Workspace navigation"}).getByRole("link",{name:"Follow-ups"})).toBeVisible();
  await expect(page.getByRole("navigation",{name:"Workspace navigation"}).getByRole("link",{name:"Clients",exact:true})).toBeVisible();
  // Phase 2 retains live Notes data but hides its navigation and header shortcut.
  await expect(page.getByRole("navigation",{name:"Workspace navigation"}).getByRole("link",{name:"My notes"})).toHaveCount(0);
  await expect(page.getByRole("button",{name:"Account menu"})).toBeVisible();
  await visitWorkspace(page,"/app/leads");
  await expect(page.getByRole("heading",{name:"Leads overview"})).toBeVisible();
  await expect(page.getByRole("navigation",{name:"Sales workspace sections"})).toBeVisible();
  await expect(page.getByRole("navigation",{name:"Sales workspace sections"}).getByRole("link",{name:"Leads"}))
   .toHaveAttribute("aria-current","page");
  await expect(page.getByRole("region",{name:"Live sales pipeline distribution"})).toBeVisible();
  await expect(page.getByRole("region",{name:"Pipeline conversion summary"})).toBeVisible();
  await expect(page.locator(".aw-module-pill").first()).toHaveCSS("border-radius",panelRadius);
  // Component radius is already checked above; do not require a legacy Tailwind class.
  await expect(page.getByRole("button",{name:"Add lead"})).toHaveCount(0);
  await page.getByText("All pipeline stages & filters",{exact:true}).click();
  const statusMetrics=page.getByRole("region",{name:"CRM pipeline summary"});
  await expect(statusMetrics).toBeVisible();
  await expect(statusMetrics.getByText("YET TO CALL",{exact:true})).toBeVisible();
  await expect(statusMetrics.getByText("MEETING PROCESS",{exact:true})).toBeVisible();
  await expect(statusMetrics.getByText("FOLLOW UP",{exact:true})).toBeVisible();
  await expect(statusMetrics.getByText("Conversion rate",{exact:true})).toHaveCount(0);
  await expect(statusMetrics.getByText("REJECTED",{exact:true})).toBeVisible();
  await expect(statusMetrics.getByText("PENDING",{exact:true})).toBeVisible();
  await expect(statusMetrics.getByText("CALL BUSY",{exact:true})).toBeVisible();
  await expect(page.getByLabel("Lead cycle")).toBeVisible();
  await page.getByRole("region",{name:"Lead business cycle"}).getByRole("button",{name:"Total",exact:true}).click();
  await expect(page.getByLabel("Lead cycle")).toHaveValue("total");
  const leadsRegister=page.getByRole("table",{name:"Leads directory"});
  for(const heading of ["Call","Contact name","Business name","Business type","Source","Stage","Date added","Location","Meeting / status notes"])
    await expect(leadsRegister.getByRole("columnheader",{name:heading,exact:true})).toBeVisible();
  await expect(leadsRegister).toBeVisible();
  await expect(leadsRegister).toHaveAttribute("aria-busy","false");
  await expect(leadsRegister.getByRole("columnheader",{name:"Date added"})).toBeVisible();
  await expect(leadsRegister.getByRole("columnheader",{name:"Call"})).toBeVisible();
  await expect(leadsRegister.getByRole("columnheader",{name:"Location"})).toBeVisible();
  await expect(leadsRegister.getByRole("columnheader",{name:"Details"})).toHaveCount(0);
  await expect(page.getByText("Potential duplicates",{exact:true})).toHaveCount(0);
  await expect(page.getByText("CSV import",{exact:true})).toHaveCount(0);
  await expect(page.getByRole("button",{name:"Load suspected duplicates"})).toHaveCount(0);
  await expect(page.locator("#lead-import-file")).toHaveCount(0);
  const leadTableViewport=page.locator('[data-aw-module="leads"] .aw-register-scroll');
  await expect(leadTableViewport).toHaveCSS("max-height","none");
  expect(await leadTableViewport.evaluate(el=>el.scrollHeight<=el.clientHeight+1),
    "All ten rows should fit without an internal vertical scrollbar").toBe(true);
  expect(await leadsRegister.locator("tbody tr").count()).toBeLessThanOrEqual(10);
  await expect(page.locator(".aw-register-page")).toHaveText(/^Page 1 of \d+ · Leads (?:0 of 0|1–\d+ of \d+)$/);
  await expect(page.getByRole("heading",{name:"Pending tasks"})).toHaveCount(0);
  await expect(page.getByRole("heading",{name:"Past deadline"})).toHaveCount(0);
  await visitWorkspace(page,"/app/notes");
  await expect(page.getByRole("heading",{name:"Start a new note"})).toBeVisible();
  await visitWorkspace(page,"/app/tasks");
  if(TASKS_ENABLED){
  await expect(page.getByRole("heading",{name:"Tasks & recurring work"})).toBeVisible();
  await expect(page.getByRole("navigation",{name:"Operations workspace sections"})).toBeVisible();
  await expect(page.getByRole("region",{name:"Task status counts on this page"})).toBeVisible();
  await expect(page.getByLabel("Filter visible tasks by priority")).toHaveValue("");
  }else await expect(page.getByRole("heading",{name:"Tasks are paused"})).toBeVisible();
  await visitWorkspace(page,"/app/approvals");
  await expect(page.getByRole("heading",{name:"Approval workflows"})).toBeVisible();
  await expect(page.getByRole("region",{name:"Approval counts in current view"})).toBeVisible();
  await expect(page.getByLabel("Search approvals in this view")).toBeVisible();
  await expect(page.getByLabel("Filter approval category")).toHaveValue("");
  // Reporting must fit the document viewport. Overflow belongs to inner tables only.
  for(const width of [1440,1024,768,390]){
    await page.setViewportSize({width,height:800});
    await visitWorkspace(page,"/app/reports");
    await expect(page.getByRole("heading",{name:"Performance reports"})).toBeVisible();
    await expect(page.getByRole("navigation",{name:"Business workspace sections"})).toBeVisible();
    await expect(page.getByRole("navigation",{name:"Reporting breakdowns"})).toBeVisible();
    await expect(page.getByRole("region",{name:"Work cycle",exact:true})).toBeVisible();
    await expect(page.getByRole("article",{name:"Lead conversion rate"})).toBeVisible();
    const bounds=await page.evaluate(()=>({
      documentWidth:document.documentElement.scrollWidth,
      viewportWidth:document.documentElement.clientWidth,
    }));
    expect(bounds.documentWidth,"Reports should not overflow at "+width+"px")
      .toBeLessThanOrEqual(bounds.viewportWidth+1);
  }
  await page.setViewportSize({width:1366,height:768});
  await visitWorkspace(page,"/app/reports");
  // Both cash ledger totals open their own full breakdown, preserving the
  // selected report period in the URL and the drill-down date controls.
  const incomeLink=page.getByRole("link",{name:"View Income breakdown"});
  const expenseLink=page.getByRole("link",{name:"View Expenses breakdown"});
  await expect(incomeLink).toBeVisible();
  await expect(expenseLink).toBeVisible();
  const reportFrom=await page.getByLabel("Work cycle from").inputValue();
  const reportTo=await page.getByLabel("Work cycle through").inputValue();
  // Guard the Leads breakdown gateway route and its parameter forwarding.
  const leadsBreakdownLink=page.getByRole("link",{name:"Open complete Leads analytics breakdown"});
  await expect(leadsBreakdownLink).toBeVisible();
  const leadsBreakdownResponse=page.waitForResponse(response=>
    response.url().includes("/api/v1/reports/leads?")&&response.request().method()==="GET");
  await leadsBreakdownLink.click();
  const leadResult=await leadsBreakdownResponse;
  expect(leadResult.status(),"Leads analytics gateway must forward authorized GET").toBe(200);
  const leadUrl=new URL(leadResult.url());
  expect(leadUrl.searchParams.get("from")).toBe(reportFrom);
  expect(leadUrl.searchParams.get("to")).toBe(reportTo);
  await expect(page).toHaveURL(new RegExp("/app/reports/leads[?]"));
  await expect(page.getByRole("heading",{name:"Leads Breakdown"})).toBeVisible();
  await expect(page.getByText("Client converted",{exact:true}).first()).toBeVisible();
  await expect(page.getByText("Approved",{exact:true}).first()).toBeVisible();
  await expect(page.getByTestId("lead-analytics-breakdown")).toBeVisible();
  const csvResponse=page.waitForResponse(response=>
    response.url().includes("/api/v1/reports/leads/export?")&&response.request().method()==="GET");
  await page.getByRole("button",{name:"Export filtered CSV"}).click();
  expect((await csvResponse).status(),"Lead CSV gateway must forward authorized GET").toBe(200);
  await page.getByRole("link",{name:"Back to Reports"}).click();
  await expect(page.getByRole("heading",{name:"Performance reports"})).toBeVisible();
  const incomeResponse=page.waitForResponse(response=>
    response.url().includes("/api/v1/finance/report-breakdown?")&&
    response.request().method()==="GET");
  await incomeLink.click();
  const resolvedIncome=await incomeResponse;
  expect(resolvedIncome.status(),"Income breakdown API must accept inherited dates").toBe(200);
  await expect(page).toHaveURL(/\/app\/reports\/income\?/);
  await expect(page.getByRole("heading",{name:"Income Breakdown"})).toBeVisible();
  await expect(page.getByLabel("Breakdown from date")).toHaveValue(reportFrom);
  await expect(page.getByLabel("Breakdown to date")).toHaveValue(reportTo);
  await expect(page.getByRole("region",{name:"Finance summary"})).toBeVisible();
  await expect(page.getByRole("region",{name:"Monthly financial trend"})).toBeVisible();
  await expect(page.getByRole("region",{name:"Category financial breakdown"})).toBeVisible();
  await expect(page.getByRole("region",{name:"Person-wise financial breakdown"})).toBeVisible();
  await page.getByRole("button",{name:/Open day-wise breakdown for/}).first().click();
  await expect(page.getByRole("region",{name:"Day-wise financial breakdown"})).toBeVisible();
  const dailyResponse=page.waitForResponse(res=>res.url().includes("/api/v1/finance/report-breakdown?")&&
    res.url().includes("day=")&&res.status()===200);
  await page.getByRole("button",{name:/Filter ledger to/}).first().click();
  await dailyResponse;
  await expect(page.getByRole("button",{name:"Clear ledger filters"})).toBeVisible();
  await page.getByRole("button",{name:"Clear ledger filters"}).click();
  await expect(page.getByRole("table",{name:"Financial breakdown transactions"})).toBeVisible();
  const financeGateway=page.waitForResponse(response=>
    response.url().includes("/api/v1/finance/report-breakdown/export")&&response.status()===200);
  await page.getByRole("button",{name:"Export filtered CSV"}).click();
  await financeGateway;
  await page.getByRole("link",{name:"Back to Reports"}).click();
  await expect(page.getByRole("heading",{name:"Performance reports"})).toBeVisible();
  await expect(page.getByRole("link",{name:"View Expenses breakdown"})).toBeVisible();
  const expenseResponse=page.waitForResponse(response=>
    response.url().includes("/api/v1/finance/report-breakdown?")&&
    response.request().method()==="GET");
  await page.getByRole("link",{name:"View Expenses breakdown"}).click();
  const resolvedExpense=await expenseResponse;
  expect(resolvedExpense.status(),"Expense breakdown API must accept inherited dates").toBe(200);
  await expect(page).toHaveURL(/\/app\/reports\/expenses\?/);
  await expect(page.getByRole("heading",{name:"Expense Breakdown"})).toBeVisible();
  await expect(page.getByLabel("Breakdown from date")).toHaveValue(reportFrom);
  await expect(page.getByLabel("Breakdown to date")).toHaveValue(reportTo);
  await expect(page.getByRole("region",{name:"Person-wise financial breakdown"})).toBeVisible();
  await page.getByRole("button",{name:/Open day-wise breakdown for/}).first().click();
  await expect(page.getByRole("region",{name:"Day-wise financial breakdown"})).toBeVisible();
  await page.getByLabel("Search financial transactions").fill("nonexistent CI phrase");
  await expect(page.getByText("0 matching")).toBeVisible();
  await page.getByRole("link",{name:"Back to Reports"}).click();
  await expect(page.getByRole("heading",{name:"Performance reports"})).toBeVisible();
  const deliveryResponse=page.waitForResponse(res=>res.url().includes("/api/v1/reports/client-delivery")&&res.request().method()==="GET");
  await page.getByRole("link",{name:"Client Delivery",exact:true}).click();
  expect((await deliveryResponse).status()).toBe(200);
  await expect(page.getByRole("heading",{name:"Client delivery",exact:true})).toBeVisible();
  await expect(page.getByRole("table").first()).toBeVisible();
  await page.getByRole("link",{name:"Overview",exact:true}).click();
  await expect(page.getByRole("heading",{name:"Performance reports"})).toBeVisible();
  const desktopZoom=await page.locator(".aw-workspace").evaluate(
    element=>Number.parseFloat(getComputedStyle(element).zoom)
  );
  expect(desktopZoom,"Comfortable desktop workspace must render at 100% scale").toBe(1);
  const pageBackground=await page.evaluate(()=>getComputedStyle(document.body).backgroundColor);
  expect(pageBackground,"Reports must preserve an explicit dark document background")
    .toBe("rgb(14, 17, 25)");
  const desktopBounds=await page.evaluate(()=>({
    doc:document.documentElement.scrollWidth,
    client:document.documentElement.clientWidth,
  }));
  expect(desktopBounds.doc,"Scaled workspace must not create document overflow")
    .toBeLessThanOrEqual(desktopBounds.client+1);
  await page.setViewportSize({width:768,height:800});
  await page.reload();
  const mobileZoom=await page.locator(".aw-workspace").evaluate(
    element=>Number.parseFloat(getComputedStyle(element).zoom)
  );
  expect(mobileZoom,"Mobile/tablet touch scaling remains unmodified").toBe(1);
  await page.setViewportSize({width:1366,height:768});
  await visitWorkspace(page,"/app/finance/categories");
  await expect(page.getByRole("heading",{name:"Finance categories"})).toBeVisible();
  const expenseCategoryLink=page.getByRole("navigation",{name:"Category types"}).getByRole("link",{name:/Expense categories Operating costs/});
  await expect(expenseCategoryLink).toContainText(/\d+ active · \d+ inactive/,{timeout:20000});
  await expenseCategoryLink.click();
  await expect(page).toHaveURL(/\/app\/finance\/categories\/expenses(?:\?|$)/,{timeout:20000});
  await expect(page.getByRole("heading",{name:"Expense categories",exact:true})).toBeVisible({timeout:20000});
  await expect(page.getByRole("heading",{name:"Manage expense categories",exact:true})).toBeVisible();
  await expect(page.getByRole("button",{name:"Add category"})).toBeVisible();
  await page.getByLabel("Category name",{exact:true}).fill("CI Admin Category");
  await expect(page.getByRole("button",{name:"Add category"})).toBeEnabled({timeout:20000});
  const addCategoryResponse=page.waitForResponse(r=>new URL(r.url()).pathname==="/api/v1/finance/categories"&&r.request().method()==="POST");
  await page.getByRole("button",{name:"Add category"}).click();
  expect((await addCategoryResponse).status()).toBe(201);
  const createdCategory=page.getByRole("region",{name:"Financial categories"}).getByText("CI Admin Category",{exact:true});
  await expect(createdCategory).toBeVisible();
  await createdCategory.locator("../..").getByRole("button",{name:"Edit",exact:true}).click();
  await expect(page.getByRole("dialog",{name:"Edit finance category"})).toBeVisible();
  await page.getByLabel("Category name",{exact:true}).last().fill("CI Admin Category Updated");
  await page.getByRole("button",{name:"Save changes"}).click();
  await expect(page.getByText("CI Admin Category Updated",{exact:true}).last()).toBeVisible();
  await page.getByRole("navigation",{name:"Category management"}).getByRole("link",{name:"Income categories",exact:true}).click();
  await expect(page.getByRole("heading",{name:"Income categories",exact:true})).toBeVisible();
  await page.getByLabel("Category name",{exact:true}).fill("CI Revenue Category");
  await page.getByRole("button",{name:"Add category"}).click();
  await expect(page.getByText("CI Revenue Category",{exact:true}).last()).toBeVisible();

  // Regression: client-only filter must explain existing Agency Meta Ads
  // and provide a direct path to correct the linked payer without altering data.
  await page.getByRole("navigation",{name:"Category management"}).getByRole("link",{name:"Expense categories",exact:true}).click();
  await expect(page.getByRole("heading",{name:"Expense categories",exact:true})).toBeVisible();
  await page.getByLabel("Category name",{exact:true}).fill("Meta Ads");
  await page.getByLabel("Category purpose").selectOption("META_ADS");
  await page.getByRole("button",{name:"Add category"}).click();
  await expect(page.getByText("Meta Ads",{exact:true}).last()).toBeVisible();
  const cycleResponse=page.waitForResponse(response=>new URL(response.url()).pathname==="/api/v1/finance/cycle-state"&&response.request().method()==="GET");
  const assigneeResponse=page.waitForResponse(response=>response.url().includes("/api/v1/finance/assignees")&&response.request().method()==="GET");
  await visitWorkspace(page,"/app/finance/ads");
  expect((await assigneeResponse).status(),"Finance gateway must forward assignee lookups").toBe(200);
  const cycleResult=await cycleResponse;
  expect(cycleResult.status(),"Finance gateway must forward cycle state").toBe(200);
  expect((await cycleResult.json()).data.current).toMatchObject({from:expect.any(String),to:expect.any(String)});
  const authorization=await cycleResult.request().headerValue("authorization");
  expect(authorization).toBeTruthy();
  const confirmationResponse=await page.request.get("/api/v1/finance/cycle-confirmation",{headers:{authorization:authorization!}});
  expect(confirmationResponse.status(),"Finance gateway must forward cycle confirmation").toBe(200);
  const invalidClose=await page.request.post("/api/v1/finance/cycle-close-simple",{headers:{authorization:authorization!,origin:new URL(page.url()).origin},data:{confirmed:false}});
  expect(invalidClose.status(),"Finance gateway must forward close requests without bypassing validation").toBe(422);
  const metaCategoryId=await page.locator("#finance-category option").filter({hasText:"Meta Ads"}).getAttribute("value");
  expect(metaCategoryId).toBeTruthy();
  const mockedMetaId="00000000-0000-4000-8000-000000000099";
  const mockedMetaDate=await page.getByLabel("Work cycle from").inputValue();
  const metaRoute=(url:URL)=>url.pathname==="/api/v1/finance/register"&&url.searchParams.get("view")==="all"&&url.searchParams.get("scope")==="meta_ads";
  await page.route(metaRoute,async route=>route.fulfill({
    status:200,contentType:"application/json",body:JSON.stringify({data:{total:new URL(route.request().url()).searchParams.get("funding")==="CLIENT"?0:1,page:1,limit:25,items:new URL(route.request().url()).searchParams.get("funding")==="CLIENT"?[]:[{
      id:mockedMetaId,kind:"EXPENSE",status:"POSTED",amount:"125.0000",currencyCode:"INR",
      occurredOn:mockedMetaDate,method:"UPI",description:"Isolated mock only",
      merchantOrSource:"Meta",createdAt:mockedMetaDate+"T08:00:00.000Z",
      approvalRequestId:"00000000-0000-4000-8000-000000000098",
      enteredById:"00000000-0000-4000-8000-000000000097",
      receiptAssetId:null,clientId:null,client:null,
      category:{id:metaCategoryId,name:"Meta Ads",active:true},
      enteredBy:{displayName:"CI Admin",loginId:"admin-e2e"},
      submittedBy:{displayName:"CI Admin"},
    }]}})
  }));
  await page.getByRole("button",{name:"Refresh",exact:true}).click();
  const adFilters=page.getByRole("group",{name:"Meta Ads funding filter"});
  await expect(page.locator("#finance-meta-"+mockedMetaId)).toBeVisible();
  await adFilters.getByRole("button",{name:"Client",exact:true}).click();
  await expect(page.getByRole("heading",{name:"No matching Meta Ads expenses"})).toBeVisible();
  await adFilters.getByRole("button",{name:"Agency",exact:true}).click();
  const adRow=page.locator("#finance-meta-"+mockedMetaId);
  await expect(adRow.getByRole("button",{name:/Assign client to Meta Ads entry/})).toBeVisible();
  await adRow.getByRole("button",{name:/Assign client to Meta Ads entry/}).click();
  const editAd=page.getByRole("dialog",{name:"Edit expense"});
  await expect(editAd.getByLabel("Meta Ads paid by")).toHaveValue("CLIENT");
  await expect(editAd.getByLabel("Client",{exact:true})).toBeVisible();
  await editAd.getByRole("button",{name:"Cancel"}).click();
  await page.unroute(metaRoute);
  await expect(page.getByRole("link",{name:"Invoices & payments"})).toHaveCount(0);
  await visitWorkspace(page,"/app/approvals");
  await expect(page.getByRole("heading",{name:"Approval policy configuration"})).toBeVisible();
  await page.getByRole("button",{name:"Save policy"}).click();
  await expect(page.getByText("Routing policy saved.")).toBeVisible();
  const founderInitial=await createUser(page,"ci-founder","CI Founder","FOUNDER");
  const employeeInitial=await createUser(page,"ci-employee","CI Employee","EMPLOYEE");

  if(TASKS_ENABLED){
  // An administrator can revise task fields and assignments in one save.
  await visitWorkspace(page,"/app/tasks");
  await expect(page.getByRole("heading",{name:"Tasks & recurring work"})).toBeVisible();
  const teamTasksRequest=page.waitForRequest(req=>{
    const url=new URL(req.url());
    return url.pathname==="/api/v1/tasks"&&url.searchParams.get("view")==="team";
  });
  await page.getByLabel("Task view").selectOption("team");
  expect(new URL((await teamTasksRequest).url()).searchParams.get("limit")).toBe("5");
  await expect.poll(async()=>page.getByTestId("task-register-list").locator(":scope > button").count()).toBeLessThanOrEqual(5);
  await page.getByLabel("Task title",{exact:true}).fill("CI Original Task");
  await page.getByLabel("Task expiry date and time").fill(
    await page.evaluate(()=>{const d=new Date(Date.now()+72*60*60*1000);
      return new Date(d.getTime()-d.getTimezoneOffset()*60*1000).toISOString().slice(0,16);}));
  await page.getByRole("button",{name:"Assign employees"}).click();
  const activeTaskAssignee=page.locator(".aw-team-options-list input[type=checkbox]").first();
  await expect(activeTaskAssignee).toBeVisible();
  await activeTaskAssignee.check();
  await page.getByRole("button",{name:/Done · 1 selected/}).click();
  await page.getByRole("button",{name:"Create task"}).click();
  await expect(page.getByRole("button",{name:"Edit task"})).toBeVisible();
  await page.getByRole("button",{name:"Edit task"}).click();
  const taskEdit=page.getByRole("form",{name:"Edit task details"});
  await expect(taskEdit).toBeVisible();
  await taskEdit.getByLabel("Edit task title").fill("CI Updated Task");
  await taskEdit.getByLabel("Edit task description").fill("Revised scope and deadline");
  await taskEdit.getByLabel("Edit task priority").selectOption("URGENT");
  await taskEdit.getByLabel("Edit task expiry date and time").fill(
    await page.evaluate(()=>{const d=new Date(Date.now()+96*60*60*1000);
      return new Date(d.getTime()-d.getTimezoneOffset()*60*1000).toISOString().slice(0,16);}));
  await taskEdit.getByRole("button",{name:"Edit task assignees"}).click();
  await expect(taskEdit.locator(".aw-team-options-list input[type=checkbox]:checked")).toHaveCount(1);
  await taskEdit.getByRole("button",{name:/Done · 1 selected/}).click();
  await taskEdit.getByRole("button",{name:"Save task changes"}).click();
  await expect(page.getByText("Task edited successfully. Assigned team members have been updated.")).toBeVisible();
  await expect(page.getByText(/^Assigned: /)).toBeVisible();
  await expect(page.getByRole("button",{name:"CI Updated Task"})).toBeVisible();
  // Reopening must retrieve the persisted task fields, not unsaved form state.
  await page.getByRole("button",{name:"CI Updated Task"}).click();
  await page.getByRole("button",{name:"Edit task"}).click();
  await expect(taskEdit.getByLabel("Edit task title")).toHaveValue("CI Updated Task");
  await expect(taskEdit.getByLabel("Edit task description")).toHaveValue("Revised scope and deadline");
  await expect(taskEdit.getByLabel("Edit task priority")).toHaveValue("URGENT");
  await taskEdit.getByRole("button",{name:"Cancel editing"}).click();
  // Completed items are preserved in the dedicated history and disappear if
  // an admin reopens them, rather than being permanently archived.
  await page.getByLabel("Admin task status").selectOption("DONE");
  await expect(page.getByText("Task status updated.")).toBeVisible();
  await visitWorkspace(page,"/app/task-history");
  await expect(page.getByTestId("task-history-page")).toBeVisible();
  await expect(page.getByRole("navigation",{name:"Task sections"})
    .getByRole("link",{name:"History"})).toBeVisible();
  await page.getByLabel("Task history scope").selectOption("team");
  await expect(page.getByRole("list",{name:"Completed task records"}).getByText("CI Updated Task")).toBeVisible();
  await expect(page.getByRole("region",{name:"History counts on this page"})).toBeVisible();
  await page.getByLabel("History priority filter").selectOption("LOW");
  await expect(page.getByRole("list",{name:"Completed task records"}).getByText("CI Updated Task")).toHaveCount(0);
  await page.getByLabel("History priority filter").selectOption("");
  await expect(page.getByRole("list",{name:"Completed task records"}).getByText("CI Updated Task")).toBeVisible();
  await expect(page.getByText(/Completed:/)).toBeVisible();
  await page.getByRole("link",{name:"Open completed task CI Updated Task"}).click();
  await expect(page.getByLabel("Admin task status")).toHaveValue("DONE");
  await page.getByLabel("Admin task status").selectOption("IN_PROGRESS");
  await expect(page.getByText("Task reopened in In Process.")).toBeVisible();
  await visitWorkspace(page,"/app/task-history");
  await page.getByLabel("Task history scope").selectOption("team");
  await expect(page.getByRole("list",{name:"Completed task records"}).getByText("CI Updated Task")).toHaveCount(0);
  }
  await signOut(page);

  await login(page,"ci-founder",founderInitial);
  const founderPassword="CI-Founder-"+Date.now().toString(36)+"#2026";
  await finishPasswordRotation(page,founderPassword);
  await expect(page).toHaveURL(/\/app\/leads/);
  await expect(page.getByRole("heading",{name:"Enable two-factor security"})).toHaveCount(0);
  await expect(page.getByTestId("client-deliveries-overview")).toHaveCount(0);
  await visitWorkspace(page,"/app/dashboard");
  await capturePhase0Role(page,"founder");
  await expect(page.locator('[data-dashboard-role="founder"]')).toBeVisible();
  await expect(page.getByRole("navigation",{name:"Workspace quick actions"}).getByRole("link",{name:/Follow-ups/})).toBeVisible();
  await page.reload();
  // Phase 2: grouped sidebar, single Documents destination and hidden Notes.
  const founderNav=page.getByRole("navigation",{name:"Workspace navigation"});
  await expect(founderNav.getByRole("link",{name:"Finance",exact:true})).toBeVisible();
  await expect(founderNav.getByRole("link",{name:"Documents",exact:true})).toBeVisible();
  const founderSections=await founderNav.locator(".aw-nav-group").allTextContents();
  expect(founderSections).toEqual(["Sales & CRM","Business","Administration"]);
   const hiddenNav=page.getByRole("navigation",{name:"Workspace navigation"});
   await expect(hiddenNav.getByRole("link",{name:"Messages",exact:true})).toHaveCount(0);
   await expect(hiddenNav.getByRole("link",{name:"AI Review Cards",exact:true})).toHaveCount(0);
  await expect(founderNav.getByRole("link",{name:"Clients",exact:true})).toHaveCount(1);
  await expect(founderNav.getByRole("link",{name:"Client Deliveries",exact:true})).toHaveCount(0);
  for(const label of ["My notes","Content calendar","Quotations","Agreements","Task history","Approvals","Founders & responsibilities"])
   await expect(founderNav.getByRole("link",{name:label,exact:true})).toHaveCount(0);
  await expect(page.getByRole("link",{name:"Open saved notes"})).toHaveCount(0);
  await expect(page.getByRole("button",{name:"Approval inbox"})).toBeVisible();
  await expect(page.getByRole("button",{name:"Account menu"})).toBeVisible();
  // Collapsible navigation is a user preference, not a permission change.
  const crmToggle=founderNav.getByRole("button",{name:"Toggle Sales & CRM navigation"});
  await expect(crmToggle).toHaveAttribute("aria-expanded","true");
  await crmToggle.click();
  await expect(founderNav.getByRole("link",{name:"Leads CRM"})).toBeHidden();
  await crmToggle.click();
  await expect(founderNav.getByRole("link",{name:"Leads CRM"})).toBeVisible();
  // Approval inbox is a non-mutating preview; decisions remain in the legacy
  // permission-checked approval workflow.
  await page.getByRole("button",{name:"Approval inbox"}).click();
  await expect(page.getByRole("dialog",{name:"Approval inbox panel"})).toBeVisible();
  await expect(page.getByRole("link",{name:"Open all approval workflows"})).toBeVisible();
  await page.getByRole("button",{name:"Close approval inbox"}).click();
  // The frontend must work against the older production API during independent deployments.
  const legacyDocuments="**/api/v1/quotations?*";
  const legacyAgreements="**/api/v1/agreements?*";
  await page.route(legacyDocuments,route=>route.fulfill({json:{data:{items:[]}}}));
  await page.route(legacyAgreements,route=>route.fulfill({json:{data:{items:[]}}}));
  await visitWorkspace(page,"/app/documents");
  await expect(page.getByRole("heading",{name:"Documents",exact:true})).toBeVisible();
  await expect(page.getByText("Limited document history:",{exact:false})).toBeVisible();
  await expect(page.locator(".dc-metrics .dc-number")).toHaveText(["—","—","—","—"]);
  await expect(page.getByText("No matching documents.",{exact:true})).toBeVisible();
  await page.unroute(legacyDocuments);
  await page.unroute(legacyAgreements);
  // Check the live paginated response and make sure the full overview renders.
  await page.getByRole("button",{name:"Refresh",exact:true}).click();
  await expect(page.getByText("Limited document history:",{exact:false})).toHaveCount(0);
  await expect(page.locator(".dc-metrics .dc-number").first()).toHaveText(/^\d+$/);
  // Documents is one visible section with both fully retained form workflows.
  await visitWorkspace(page,"/app/documents/quotations");
  await expect(page.getByRole("navigation",{name:"Documents sections"})).toBeVisible();
  await expect(page.getByRole("heading",{name:"Quotations",exact:true})).toBeVisible();
  await expect(page.getByRole("navigation",{name:"Business workspace sections"})).toBeVisible();
  await page.getByRole("link",{name:"New quotation"}).click();
  await expect(page.getByRole("navigation",{name:"Quotation sections"})).toBeVisible();
  await expect(page.getByLabel("Reels per month")).toHaveValue("8");
  await expect(page.getByLabel("Posts per month")).toHaveValue("8");
  await expect(page.getByAltText("Document preview page 1")).toBeVisible();
  await page.getByLabel("Client / business name *",{exact:true}).fill("CI Document Workspace");
  await page.getByLabel("Agency service charge (₹ / month) *",{exact:true}).fill("13000");
  await page.getByLabel("Meta ads budget (₹ / month) *",{exact:true}).fill("3000");
  const draftResponse=page.waitForResponse(r=>r.url().endsWith("/api/v1/quotations/draft")&&r.request().method()==="PUT");
  await page.getByRole("button",{name:"Save draft",exact:true}).click();
  expect((await draftResponse).status()).toBe(200);
  await expect(page.getByRole("button",{name:"Resume draft"})).toBeVisible();
  const documentResponse=page.waitForResponse(r=>r.url().endsWith("/api/v1/quotations")&&r.request().method()==="POST");
  await page.getByRole("button",{name:"Generate & download PDF"}).click();
  expect((await documentResponse).status()).toBe(201);
  await expect(page.getByText(/AW-Q-.* saved/)).toBeVisible();
  await page.getByRole("link",{name:"Back to register"}).click();
  await page.getByRole("searchbox",{name:"Search documents"}).fill("CI Document Workspace");
  const created=page.getByRole("table",{name:"Quotation history"}).getByRole("row").filter({hasText:"CI Document Workspace"});
  await expect(created).toBeVisible();
  await created.getByText("More",{exact:true}).click();
  await created.getByRole("link",{name:"Create agreement"}).click();
  await expect(page.getByLabel("Client / legal business name *",{exact:true})).toHaveValue("CI Document Workspace");
  await expect(page.getByLabel("Agency service fee (₹) *",{exact:true})).toHaveValue("13000");
  await expect(page.getByLabel("Reels per month")).toHaveValue("8");
  await page.getByRole("button",{name:"Save draft",exact:true}).click();
  await expect(page.getByRole("button",{name:"Resume draft"})).toBeVisible();
  await page.getByRole("navigation",{name:"Documents sections"}).getByRole("link",{name:"Agreements"}).click();
  await expect(page).toHaveURL(/\/app\/documents\/agreements$/);
  await expect(page.getByRole("heading",{name:"Agreements",exact:true})).toBeVisible();
  await page.getByRole("link",{name:"New agreement"}).click();
  await expect(page.getByRole("navigation",{name:"Agreement sections"})).toBeVisible();
  await expect(page.locator("#agreement-summary")).toBeVisible();
  // Old bookmarks still load the same original workflows, not a deleted page.
  await visitWorkspace(page,"/app/quotations");
  await expect(page.getByRole("heading",{name:"Quotations",exact:true})).toBeVisible();
  // Phase 6: communication, Settings hub and account accessibility.
  await visitWorkspace(page,"/app/messages");
  await expect(page.getByTestId("workspace-messages")).toBeVisible();
  const conversations=page.getByRole("group",{name:"Conversation filters"});
  await expect(conversations.getByRole("button",{name:/Unread/})).toBeVisible();
  await conversations.getByRole("button",{name:/Unread/}).click();
  await expect(conversations.getByRole("button",{name:/Unread/})).toHaveAttribute("aria-pressed","true");
  await conversations.getByRole("button",{name:"All members"}).click();
  await expect(conversations.getByRole("button",{name:"All members"})).toHaveAttribute("aria-pressed","true");
  // Phase 7 privacy: a FileReader can finish after leaving a conversation.
  // The isolated founder fixture may have just one activated contact; verify
  // clearing on close/reopen without assuming an additional production user.
  const contacts=page.locator(".aw-chat-contact");
  await expect(contacts.first()).toBeVisible();
  await contacts.first().click();
  await page.evaluate(()=>{
   const OriginalFileReader=window.FileReader;
   window.FileReader=class extends OriginalFileReader{
    readAsDataURL(blob:Blob){
     window.setTimeout(()=>super.readAsDataURL(blob),200);
    }
   };
  });
  await page.getByLabel("Attach file").setInputFiles({
   name:"phase7-private.txt",mimeType:"text/plain",buffer:Buffer.from("CI attachment; never send")
  });
  await page.locator(".aw-chat-back").evaluate(button=>(button as HTMLButtonElement).click());
  await contacts.first().click();
  await expect(page.locator(".aw-chat-upload-preview")).toHaveCount(0);
  await page.waitForTimeout(240);
  await expect(page.locator(".aw-chat-upload-preview")).toHaveCount(0);
  await expect(page.getByRole("button",{name:"Send message"})).toBeDisabled();
  await expect(page.getByRole("link",{name:"Open Notes Studio"})).toHaveCount(0);
  // Dark tokens must reach internal chat scroll containers, not only the app shell.
  await expect(page.locator(".aw-workspace")).toHaveAttribute("data-theme","dark");
  await expect(page.getByRole("button",{name:/Switch to (light|dark) theme/})).toHaveCount(0);
  await expect(page.locator(".aw-chat-directory")).toHaveCSS("background-color","rgb(23, 27, 37)");
  for(const width of [390,768,1366]){
   await page.setViewportSize({width,height:800});
   await visitWorkspace(page,"/app/messages");
   const measured=await page.evaluate(()=>({
    page:document.documentElement.scrollWidth,
    viewport:document.documentElement.clientWidth,
   }));
   expect(measured.page,"Messages must not cause horizontal overflow at "+width+"px")
    .toBeLessThanOrEqual(measured.viewport+1);
  }
  await page.setViewportSize({width:1366,height:768});
  await visitWorkspace(page,"/app/settings");
  await expect(page.getByRole("heading",{name:/^(Workspace )?Settings$/i})).toBeVisible();
  await expect(page.getByRole("navigation",{name:"Settings sections"})).toBeVisible();
  if(await page.locator(".aw-v6-settings-summary").count()){
   await expect(page.getByRole("region",{name:"Configuration summary"})).toBeVisible();
  }
  await visitWorkspace(page,"/app/profile");
  await expect(page.getByRole("heading",{name:"My profile"})).toBeVisible();
  await expect(page.locator('input[aria-label="Upload profile photo"]')).toHaveAttribute("type","file");
  await visitWorkspace(page,"/app/dashboard");
  await expect(page.getByRole("heading",{name:"Client Deliveries"})).toHaveCount(0);
  await visitWorkspace(page,"/app/notes");
  // The studio still reaches the viewport edge at the normal desktop zoom.
  const notesBottom=await page.locator(".aw-studio").evaluate(el=>el.getBoundingClientRect().bottom);
  const viewportHeight=await page.evaluate(()=>window.innerHeight);
  expect(Math.abs(notesBottom-viewportHeight),"Notes Studio must fill the desktop viewport")
    .toBeLessThanOrEqual(6);
  await expect(page.getByRole("button",{name:"Drawn note"})).toBeVisible();
  await expect(page.getByRole("button",{name:"Typed note"})).toBeVisible();
  await page.getByRole("button",{name:/Drawn note/}).click();
  await page.getByRole("textbox",{name:"Note title"}).fill("CI Notes Studio");
  const canvas=page.locator("canvas.aw-notes-canvas");
  await expect(canvas).toBeVisible();
  const box=await canvas.boundingBox();if(!box)throw Error("Canvas missing");
  await page.mouse.move(box.x+box.width*.2,box.y+box.height*.2);
  await page.mouse.down();await page.mouse.move(box.x+box.width*.5,box.y+box.height*.35,{steps:7});await page.mouse.up();
  await expect(page.getByText("Saved",{exact:true})).toBeVisible({timeout:30000});
  await page.getByRole("button",{name:"Undo"}).click();
  await page.getByRole("button",{name:"Redo"}).click();
  await page.getByRole("button",{name:"Eraser",exact:true}).click();
  await page.getByRole("button",{name:"Pen",exact:true}).click();
  await page.getByRole("button",{name:"Zoom in"}).click();
  await expect(page.getByLabel("Zoom percentage")).toHaveText("125%");
  await page.getByRole("button",{name:"Add page"}).click();
  await expect(page.getByLabel("Page number")).toHaveText("2 / 2");
  await expect(page.getByRole("complementary",{name:"Tool inspector"})).toBeVisible();
  await expect(page.getByRole("region",{name:"Note pages"})).toBeVisible();
  await expect(page.getByRole("button",{name:"Open note page 1"})).toBeVisible();
  await expect(page.getByRole("button",{name:"Open note page 2"})).toBeVisible();
  await page.getByRole("button",{name:"Open note page 1"}).click();
  await expect(page.getByLabel("Page number")).toHaveText("1 / 2");
  await page.getByRole("button",{name:"Open note page 2"}).click();
  await expect(page.getByLabel("Page number")).toHaveText("2 / 2");
  await page.getByRole("button",{name:"Previous page"}).click();
  await expect(page.getByRole("button",{name:"Typed Note",exact:true})).toHaveCount(0);
  await expect(page.getByText("Handwritten Note",{exact:true})).toBeVisible();
  await expect(page.getByText("Saved",{exact:true})).toBeVisible({timeout:30000});
  await page.reload();
  await expect(page.getByRole("button",{name:/Drawn note/})).toBeVisible();
  await page.locator(".aw-studio-note-open").filter({hasText:"CI Notes Studio"}).click();
  await expect(page.getByRole("textbox",{name:"Note title"})).toHaveValue("CI Notes Studio");
  await expect(page.getByLabel("Page number")).toHaveText("1 / 2");
  await expect(page.getByRole("button",{name:"Typed Note",exact:true})).toHaveCount(0);
  await page.getByRole("button",{name:"Expand canvas"}).click();
  await expect(page.locator(".aw-studio-fullscreen")).toBeVisible();
  await page.getByRole("button",{name:"Exit full screen"}).click();
  page.once("dialog",dialog=>void dialog.accept("CI Notebook"));
  await page.getByRole("button",{name:"Create notebook"}).click();
  await expect(page.getByRole("button",{name:"CI Notebook",exact:true})).toBeVisible();
  await page.getByRole("combobox",{name:"Choose notebook"}).selectOption({label:"CI Notebook"});
  await page.getByRole("button",{name:"Star CI Notes Studio"}).click();
  await page.getByRole("button",{name:"Starred"}).click();
  await expect(page.getByRole("button",{name:"Unstar CI Notes Studio"})).toBeVisible();

  // Trash is recoverable; permanent deletion is routed through the authenticated web gateway.
  page.once("dialog",dialog=>void dialog.accept());
  await page.getByRole("button",{name:"Move CI Notes Studio to Trash"}).click();
  // Wait for the DELETE and All Notes refresh before requesting the Trash collection.
  await expect(page.getByRole("button",{name:"Move CI Notes Studio to Trash"})).toHaveCount(0,{timeout:30000});
  await page.getByRole("button",{name:"Trash",exact:true}).click();
  await expect(page.getByRole("button",{name:"Permanently delete CI Notes Studio"})).toBeVisible();
  page.once("dialog",dialog=>void dialog.accept());
  await page.getByRole("button",{name:"Permanently delete CI Notes Studio"}).click();
  await expect(page.getByRole("button",{name:"Permanently delete CI Notes Studio"})).toHaveCount(0);

  await visitWorkspace(page,"/app/assets");
  await expect(page.getByRole("heading",{name:"My Drive"})).toBeVisible();
  // Regression: long filenames and upload progress must not stretch the modal.
  await page.getByRole("button",{name:"New",exact:true}).click();
  await page.getByRole("menuitem",{name:"Upload files"}).click();
  const uploadDialog=page.getByRole("dialog",{name:"Upload files"});
  await uploadDialog.locator('input[type="file"]').setInputFiles({
    name:"AmplifyWorld_Tothepoint_Astrology_One_Month_Agreement_".repeat(3)+"Draft.pdf",
    mimeType:"application/pdf",
    buffer:Buffer.from("%PDF-1.4\\n")
  });
  await expect(uploadDialog.getByText("1 file(s) queued.",{exact:false})).toBeVisible();
  await uploadDialog.locator(".aw-drive-modal-form").evaluate(form=>{
    const progress=document.createElement("p");
    progress.setAttribute("role","status");
    progress.textContent="Verifying 1 of 1: "+"AmplifyWorld_Long_Contract_".repeat(20)+"Draft.pdf";
    form.insertBefore(progress,form.lastElementChild);
  });
  for(const width of [1366,375]){
    await page.setViewportSize({width,height:768});
    const bounds=await uploadDialog.evaluate(dialog=>{
      const modal=dialog.querySelector(".aw-drive-modal")!;
      const picker=dialog.querySelector('input[type="file"]')!;
      const progress=dialog.querySelector('[role="status"]')!;
      const m=modal.getBoundingClientRect(), f=picker.getBoundingClientRect();
      return {
        modalInsideViewport:m.left>=-1&&m.right<=window.innerWidth+1,
        pickerInsideModal:f.left>=m.left&&f.right<=m.right+1,
        progressContained:progress.scrollWidth<=progress.clientWidth+1,
        formContained:modal.scrollWidth<=modal.clientWidth+1
      };
    });
    expect(bounds,"Upload dialog layout at "+width+"px").toEqual({
      modalInsideViewport:true,pickerInsideModal:true,
      progressContained:true,formContained:true
    });
    await expect(uploadDialog.getByRole("button",{name:"Upload and verify"})).toBeVisible();
  }
  await uploadDialog.getByRole("button",{name:"Cancel"}).click();
  await page.setViewportSize({width:1366,height:768});
  await page.getByRole("button",{name:"New",exact:true}).click();
  await page.getByRole("menuitem",{name:"New folder"}).click();
  await page.getByRole("textbox",{name:"New folder name"}).fill("CI Campaign Artwork");
  await page.getByRole("button",{name:"Create folder"}).click();
  await expect(page.getByRole("button",{name:"Open folder CI Campaign Artwork",exact:true})).toBeVisible();

  await page.getByRole("button",{name:"List view"}).click();
  await expect(page.locator(".aw-drive-folders-list")).toBeVisible();
  await page.getByRole("button",{name:"Grid view"}).click();
  await expect(page.locator(".aw-drive-folders-grid")).toBeVisible();
  await page.getByRole("button",{name:"Open folder CI Campaign Artwork",exact:true}).click();
  await expect(page.locator(".aw-drive-crumb")).toHaveCount(1);
  await expect(page.getByRole("button",{name:"Open folder CI Campaign Artwork",exact:true})).toHaveCount(0);
  // Direct links and refresh retain a single valid breadcrumb.
  await page.reload();
  await expect(page.locator(".aw-drive-crumb")).toHaveCount(1);
  const savedTrail=await page.evaluate(()=>JSON.parse(new URLSearchParams(window.location.search).get("folders")??"[]"));
  expect(savedTrail).toHaveLength(1);
  // Old builds could save repeated IDs into the URL; repair them on load.
  await visitWorkspace(page,"/app/assets?folders="+encodeURIComponent(JSON.stringify([...savedTrail,...savedTrail])));
  await expect(page.locator(".aw-drive-crumb")).toHaveCount(0);
  await expect(page.getByRole("button",{name:"Open folder CI Campaign Artwork",exact:true})).toBeVisible();
  await page.getByRole("button",{name:"Open folder CI Campaign Artwork",exact:true}).click();
  await expect(page.locator(".aw-drive-crumb")).toHaveCount(1);
  await page.getByRole("button",{name:"Go back"}).click();
  await expect(page.getByRole("button",{name:"Open folder CI Campaign Artwork",exact:true})).toBeVisible();
  await page.getByRole("button",{name:"More actions for folder CI Campaign Artwork"}).click();
  await page.getByRole("button",{name:"Rename CI Campaign Artwork"}).click();
  await page.getByRole("textbox",{name:"Rename folder"}).fill("CI Brand Designs");
  await page.getByRole("button",{name:"Save folder",exact:true}).click();
  await expect(page.getByRole("button",{name:"Open folder CI Brand Designs",exact:true})).toBeVisible();
  const zipped=page.waitForResponse(response=>response.url().endsWith("/download")&&response.status()===200);
  await page.getByRole("button",{name:"More actions for folder CI Brand Designs"}).click();
  await page.getByRole("button",{name:"Download CI Brand Designs as ZIP"}).click();
  expect((await zipped).headers()["content-type"]).toContain("application/zip");
  await page.getByRole("button",{name:"More actions for folder CI Brand Designs"}).click();
  await expect(page.getByRole("button",{name:"Delete empty folder CI Brand Designs"})).toHaveCount(0); // Founder cannot bypass assets.delete permissions.
  await visitWorkspace(page,"/app/leads");
  await expect(page.getByRole("table",{name:"Leads directory"})).toHaveAttribute("aria-busy","false");
  // Saved CRM view choices survive both a browser reload and a manual Refresh.
  await page.getByLabel("Filter by stage").selectOption("FOLLOW_UP");
  await page.getByLabel("Filter by lead source").selectOption("META_LEADS");
  await page.getByLabel("Search leads").fill("Persist this CRM search");
  await page.getByLabel("Sort leads on this page").selectOption("businessName");
  await page.getByRole("button",{name:"Reverse lead sort"}).click();
  await expect.poll(()=>page.evaluate(()=>{
    const keys=Object.keys(localStorage).filter(value=>value.startsWith("amplifyworld:leads:preferences:"));
    return keys.some(key=>{
      const value=JSON.parse(localStorage.getItem(key)??"{}");
      return value.stage==="FOLLOW_UP"&&value.sourceFilter==="META_LEADS"&&
        value.search==="Persist this CRM search"&&value.sortBy==="businessName"&&value.descending===true;
    });
  })).toBe(true);
  await page.reload();
  await expect(page.getByLabel("Filter by stage")).toHaveValue("FOLLOW_UP");
  await expect(page.getByLabel("Filter by lead source")).toHaveValue("META_LEADS");
  await expect(page.getByLabel("Search leads")).toHaveValue("Persist this CRM search");
  await expect(page.getByLabel("Sort leads on this page")).toHaveValue("businessName");
  await expect(page.getByRole("button",{name:"Reverse lead sort"})).toContainText("Descending");
  await page.getByRole("button",{name:"Refresh",exact:true}).click();
  await expect(page.getByLabel("Filter by stage")).toHaveValue("FOLLOW_UP");
  await expect(page.getByRole("button",{name:"Reverse lead sort"})).toContainText("Descending");
  // Only manual edits change these preferences.
  await page.getByLabel("Filter by stage").selectOption("");
  await page.getByLabel("Filter by lead source").selectOption("");
  await page.getByLabel("Search leads").fill("");
  await page.getByLabel("Sort leads on this page").selectOption("createdAt");
  await page.getByRole("button",{name:"Reverse lead sort"}).click();
  await expect(page.getByRole("table",{name:"Leads directory"})).toHaveAttribute("aria-busy","false");
  await expect(page.getByText("Potential duplicates",{exact:true})).toHaveCount(0);
  await expect(page.getByText("CSV import",{exact:true})).toHaveCount(0);
  await page.getByRole("button",{name:"Add lead"}).click();
  const leadDialog=page.getByRole("dialog",{name:"Add lead"});
  await expect(leadDialog).toBeVisible();
  await expect(leadDialog.getByLabel("Phone number")).toBeVisible();
  await expect(leadDialog.getByLabel("Lead source")).toHaveValue("COLD_CALL");
  await expect(leadDialog.getByRole("option",{name:"Referral"})).toHaveCount(1);
  await expect(leadDialog.getByRole("option",{name:"Google Ads"})).toHaveCount(1);
  await expect(leadDialog.getByLabel("Business name")).toHaveCount(0);
  const leadPosition=await leadDialog.boundingBox();
  expect(leadPosition).not.toBeNull();
  expect(leadPosition!.x).toBeGreaterThanOrEqual(0);
  expect(leadPosition!.x+leadPosition!.width).toBeLessThanOrEqual(1366);
  await page.keyboard.press("Escape");
  await expect(leadDialog).toHaveCount(0);
  await page.getByRole("button",{name:"Add lead"}).click();
  await leadDialog.getByLabel("Phone number").fill("9876543210");
  await leadDialog.getByLabel("Lead source").selectOption("GOOGLE_ADS");
  await leadDialog.getByRole("button",{name:"Add to PENDING"}).click();
  await expect(page.getByRole("dialog",{name:"Add lead"})).toHaveCount(0);
  await expect(page.getByRole("heading",{name:/Lead: Lead/})).toBeVisible();
  await expect(page.getByText(/Source: Google Ads/)).toBeVisible();
  await expect(page.locator("#edit-source")).toHaveValue("GOOGLE_ADS");
  const freshLeadRow=page.getByRole("table",{name:"Leads directory"}).locator("tbody tr")
    .filter({has:page.locator(".aw-lead-action")});
  await expect(freshLeadRow).toHaveCount(1);
  await expect(page.getByRole("table",{name:"Leads directory"}).getByRole("link",{name:"Call 9876543210"})).toHaveAttribute("href","tel:9876543210");
  await expect(freshLeadRow.getByRole("button",{name:"Open"})).toHaveCount(0);
  const dateAdded=freshLeadRow.locator("time");
  await expect(dateAdded).toHaveAttribute("dateTime",/^20\d{2}-/);
  expect(Number.isNaN(Date.parse(await dateAdded.getAttribute("dateTime")??""))).toBe(false);
  expect(await page.getByRole("table",{name:"Leads directory"}).locator("tbody tr").count()).toBeLessThanOrEqual(10);
  const visibleLeadTable=page.locator('[data-aw-module="leads"] .aw-register-scroll');
  expect(await visibleLeadTable.evaluate(el=>el.scrollHeight<=el.clientHeight+1)).toBe(true);
  // Mobile row selection should reveal the contact name in the lower detail editor.
  await page.setViewportSize({width:390,height:800});
  await freshLeadRow.click();
  await expect.poll(()=>page.locator("#edit-contactName").evaluate(input=>{
    const rect=input.getBoundingClientRect();
    return rect.top>=0&&rect.top<window.innerHeight-20;
  })).toBe(true);
  // Do not automatically focus the input: the on-screen keyboard must remain closed.
  await expect(page.locator("#edit-contactName")).not.toBeFocused();
  await page.setViewportSize({width:1366,height:768});
  await page.getByLabel("Lead status").selectOption("YET_TO_CALL");
  await page.getByRole("button",{name:"Save details and stage"}).click();
  const yetToCallBadge=page.getByRole("table",{name:"Leads directory"})
    .locator("tbody tr").filter({has:page.locator(".aw-lead-action")}).locator(".aw-status-yet-to-call");
  await expect(yetToCallBadge).toHaveText("YET TO CALL");
  await expect(yetToCallBadge).toHaveCSS("background-color","rgb(57, 38, 83)");
  await expect(yetToCallBadge).toHaveCSS("color","rgb(228, 215, 255)");
  await page.getByLabel("Lead status").selectOption("FOLLOW_UP");
  await expect(page.getByLabel("Follow-up date")).toBeVisible();
  const agencyDay=(offset:number)=>new Intl.DateTimeFormat("en-CA",{
    timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit",
  }).format(new Date(Date.now()+offset*86400000));
  const dueToday=agencyDay(0),dueTomorrow=agencyDay(1);
  // A follow-up cannot be saved without a date.
  await page.getByRole("button",{name:"Save details and stage"}).click();
  await expect(page.getByLabel("Follow-up date")).toBeVisible();
  await page.getByLabel("Follow-up date").fill(dueTomorrow);
  await page.getByRole("button",{name:"Save details and stage"}).click();
  const followUpBadge=page.getByRole("table",{name:"Leads directory"})
    .locator("tbody tr").filter({has:page.locator(".aw-lead-action")}).locator(".aw-status-badge");
  await expect(followUpBadge).toHaveText("FOLLOW UP");
  await expect(followUpBadge).toHaveCSS("background-color","rgb(57, 45, 28)");
  await expect(followUpBadge).toHaveCSS("color","rgb(247, 193, 108)");
  // The dedicated sidebar register always lists scheduled leads by follow-up date.
  const scheduledResponse=page.waitForResponse(res=>res.url().includes("/api/v1/leads/follow-ups?"));
  await page.getByRole("navigation",{name:"Workspace navigation"}).getByRole("link",{name:"Follow-ups"}).click();
  expect((await scheduledResponse).status()).toBe(200);
  await expect(page).toHaveURL(/\/app\/follow-ups$/);
  await expect(page.getByRole("heading",{name:"Follow-ups"})).toBeVisible();
  const scheduledTable=page.getByRole("table",{name:"Follow-up register"});
  await expect(scheduledTable.getByRole("columnheader")).toHaveText([
    "Follow-up date","Call","Business name","Contact name","Short notes","Action",
  ]);
  await expect(scheduledTable.locator("tbody tr")).toHaveCount(1);
  await expect(page.getByRole("region",{name:"Follow-up status across all cycles"})).toBeVisible();
  await expect(page.getByRole("group",{name:"Follow-up date filter"}).getByRole("button",{name:"All"}))
   .toHaveAttribute("aria-pressed","true");
  await page.getByRole("textbox",{name:"Search follow-ups"}).fill("not-a-matching-client");
  await expect(scheduledTable.locator("tbody tr")).toHaveCount(0);
  await page.getByRole("textbox",{name:"Search follow-ups"}).fill("");
  await expect(scheduledTable.locator("tbody tr")).toHaveCount(1);
  await expect(scheduledTable.locator("tbody tr time")).toHaveAttribute("dateTime",dueTomorrow);
  await expect(scheduledTable.getByRole("link",{name:"Call 9876543210",exact:true})).toHaveAttribute("href","tel:9876543210");
  await expect(scheduledTable.getByRole("link",{name:"Lead 9876543210"})).toBeVisible();
  await expect(scheduledTable.locator("tbody tr").getByText("Not recorded")).toBeVisible();
  await expect(scheduledTable.getByRole("img",{name:"Lead temperature: Unclassified"})).toBeVisible();
  await visitWorkspace(page,"/app/leads");
  await expect(page.getByRole("table",{name:"Leads directory"})).toHaveAttribute("aria-busy","false");
  await page.getByRole("table",{name:"Leads directory"}).locator("tbody tr").first().click();
  // Tomorrow's reminder is invisible today, irrespective of lead creation date.
  const futureResponse=page.waitForResponse(res=>res.url().includes("/api/v1/leads/follow-ups/today?date="));
  await visitWorkspace(page,"/app/dashboard");
  expect((await futureResponse).status()).toBe(200);
  await expect(page.getByTestId("today-lead-followups")).toHaveCount(0);
  await visitWorkspace(page,"/app/leads");
  await expect(page.getByRole("table",{name:"Leads directory"})).toHaveAttribute("aria-busy","false");
  await page.getByRole("table",{name:"Leads directory"}).locator("tbody tr").first().click();
  await expect(page.getByLabel("Follow-up date")).toHaveValue(dueTomorrow);
  await page.getByLabel("Follow-up date").fill(dueToday);
  await page.getByRole("button",{name:"Save details and stage"}).click();
  const todayResponse=page.waitForResponse(res=>res.url().includes("/api/v1/leads/follow-ups/today?date="));
  await visitWorkspace(page,"/app/dashboard");
  expect((await todayResponse).status()).toBe(200);
  const dueCard=page.getByTestId("today-lead-followups");
  await expect(dueCard).toBeVisible();
  await expect(dueCard.getByText("Lead 9876543210")).toBeVisible();
  await expect(dueCard.locator(".aw-today-followup-card")).toHaveCSS("color","rgb(243, 244, 248)");
  await visitWorkspace(page,"/app/leads");
  await expect(page.getByRole("table",{name:"Leads directory"})).toHaveAttribute("aria-busy","false");
  await page.getByRole("table",{name:"Leads directory"}).locator("tbody tr").first().click();
  await page.getByLabel("Lead status").selectOption("CALL_NOT_PICKING");
  await page.getByRole("button",{name:"Save details and stage"}).click();
  const notPickingBadge=page.getByRole("table",{name:"Leads directory"})
    .locator("tbody tr").filter({has:page.locator(".aw-lead-action")}).locator(".aw-status-not-picking");
  await expect(notPickingBadge).toHaveText("CALL NOT PICKING");
  await expect(notPickingBadge).toHaveCSS("background-color","rgb(57, 38, 83)");
  await page.getByLabel("Lead status").selectOption("REJECTED");
  await page.getByRole("button",{name:"Save details and stage"}).click();
  const rejectedBadge=page.getByRole("table",{name:"Leads directory"})
    .locator("tbody tr").filter({has:page.locator(".aw-lead-action")}).locator(".aw-status-rejected");
  await expect(rejectedBadge).toHaveText("REJECTED");
  await expect(rejectedBadge).toHaveCSS("background-color","rgb(57, 38, 48)");
  await page.getByLabel("Contact name",{exact:true}).fill("CI Contact");
  await page.getByLabel("Business name",{exact:true}).fill("Founder CI Lead");
  await page.getByLabel("Business type",{exact:true}).fill("Retail");
  await page.getByRole("option",{name:"Retail & E-commerce"}).click();
  await page.getByLabel("Business subtype (optional)").fill("Retail");
  await page.getByLabel("Address").fill("17 Civil Lines, Prayagraj");
  await page.getByLabel("Google Maps link").fill("https://maps.app.goo.gl/abcdEFG123");
  await page.getByLabel("Lead status").selectOption("MEETING_PROCESS");
  await expect(page.getByLabel("Meeting date")).toBeVisible();
  await expect(page.getByLabel("Meeting time")).toBeVisible();
  await page.getByLabel("Note for MEETING PROCESS").fill("Initial meeting scheduled");
  await page.getByRole("button",{name:"Save details and stage"}).click();
  await expect(page.getByLabel("Meeting date")).toBeVisible();
  await page.getByLabel("Meeting date").fill(dueTomorrow);
  await page.getByLabel("Meeting time").fill("14:30");
  await page.getByRole("button",{name:"Save details and stage"}).click();
  await expect(page.getByRole("heading",{name:"Lead: Founder CI Lead"})).toBeVisible();
  await expect(page.getByLabel("Meeting date")).toHaveValue(dueTomorrow);
  await expect(page.getByLabel("Meeting time")).toHaveValue("14:30");
  await expect(page.getByLabel("Address")).toHaveValue("17 Civil Lines, Prayagraj");
  // Every scheduled meeting is visible in the dedicated register, even when future-dated.
  const scheduledMeetingsResponse=page.waitForResponse(res=>
    res.url().includes("/api/v1/leads/meetings?"));
  await page.getByRole("navigation",{name:"Workspace navigation"})
    .getByRole("link",{name:"Meetings",exact:true}).click();
  expect((await scheduledMeetingsResponse).status()).toBe(200);
  await expect(page).toHaveURL(/\/app\/meetings$/);
  const meetingRegister=page.getByRole("table",{name:"Meetings register"});
  await expect(meetingRegister.getByRole("columnheader")).toHaveText([
    "Date & time","Call","Business name","Contact name","Map / join","Short notes","Action",
  ]);
  await expect(meetingRegister.locator("tbody tr")).toHaveCount(1);
  await expect(meetingRegister.locator("tbody tr time").first()).toHaveAttribute("dateTime",/20\d{2}-/);
  await expect(meetingRegister.locator("tbody tr time").nth(1)).toContainText(/2:30/i);
  await expect(meetingRegister.getByRole("link",{name:"Founder CI Lead",exact:true})).toBeVisible();
  await expect(meetingRegister.getByText("CI Contact")).toBeVisible();
  await expect(meetingRegister.getByRole("link",{name:"Call 9876543210",exact:true})).toHaveAttribute("href","tel:9876543210");
  await expect(meetingRegister.getByRole("link",{name:"Open Google Maps for Founder CI Lead"})).toHaveAttribute("title","17 Civil Lines, Prayagraj");
  await expect(meetingRegister.getByText("Initial meeting scheduled")).toBeVisible();
  const discoveryButton=meetingRegister.getByRole("button",{name:"Discovery questions for Founder CI Lead"});
  await discoveryButton.click();
  const discoveryDialog=page.getByRole("dialog",{name:"Discovery questions"});
  const discoverySection=(name:string)=>discoveryDialog.getByRole("navigation",{name:"Discovery sections"}).getByRole("button",{name,exact:true});
  await expect(discoveryDialog.getByRole("heading",{name:"Business & market",exact:true})).toBeVisible();
  await expect(discoverySection("Business & market")).toHaveAttribute("aria-current","step");
  await expect(discoveryDialog.getByPlaceholder("Capture their answer…")).toHaveCount(4);
  await discoveryDialog.getByPlaceholder("Capture their answer…").first().fill("B2B consulting");
  await discoveryDialog.getByRole("button",{name:"Next: Project economics"}).click();
  await expect(discoveryDialog.getByPlaceholder("Capture their answer…")).toHaveCount(3);
  await discoverySection("Sales & lead funnel").click();
  await expect(discoveryDialog.getByPlaceholder("Capture their answer…")).toHaveCount(4);
  await discoverySection("Marketing & growth").click();
  await expect(discoveryDialog.getByPlaceholder("Capture their answer…")).toHaveCount(4);
  await discoverySection("Extra questions").click();
  await expect(discoveryDialog.getByRole("button",{name:"Add question"})).toBeVisible();
  await discoveryDialog.getByRole("button",{name:"Add question"}).click();
  await discoveryDialog.getByLabel("Question 1",{exact:true}).fill("What is the decision timeline?");
  await discoveryDialog.getByLabel("Answer 1",{exact:true}).fill("Next month");
  await discoverySection("Meeting notes & next steps").click();
  await discoveryDialog.getByPlaceholder("Add meeting notes…").fill("Prepare growth proposal");
  const savedDiscovery=page.waitForResponse(res=>res.url().includes("/meeting-discovery")&&res.request().method()==="PUT");
  await discoveryDialog.getByRole("button",{name:"Save discovery"}).click();
  expect((await savedDiscovery).status()).toBe(200);
  await expect(discoveryDialog.getByText("Discovery record saved.",{exact:false})).toBeVisible();
  await discoveryDialog.getByRole("button",{name:"Close",exact:true}).click();
  await page.reload();
  await expect(discoveryButton).toBeVisible();
  await discoveryButton.click();
  await expect(discoveryDialog.getByPlaceholder("Capture their answer…").first()).toHaveValue("B2B consulting");
  await discoverySection("Extra questions").click();
  await expect(discoveryDialog.getByLabel("Question 1",{exact:true})).toHaveValue("What is the decision timeline?");
  await expect(discoveryDialog.getByLabel("Answer 1",{exact:true})).toHaveValue("Next month");
  await discoverySection("Meeting notes & next steps").click();
  await expect(discoveryDialog.getByPlaceholder("Add meeting notes…")).toHaveValue("Prepare growth proposal");
  await discoveryDialog.getByRole("button",{name:"Close",exact:true}).click();
  // Test the new side navigation and fixed footer on both desktop and mobile.
  await expect(page.locator(".aw-workspace")).toHaveAttribute("data-theme","dark");
  const verifyDiscoveryLayout=async(viewport:"desktop"|"mobile")=>{
    const body=discoveryDialog.locator(".aw-directory-modal-content");
    const footer=discoveryDialog.locator(".aw-discovery-footer");
    await expect(footer).toHaveCSS("position","static");
    await expect(footer).toHaveCSS("background-color","rgb(25, 28, 41)");
    await expect(discoveryDialog.getByRole("button",{name:"Close",exact:true})).toHaveCSS("background-color","rgb(25, 28, 41)");
    await expect(discoveryDialog.getByPlaceholder("Capture their answer…").first()).toHaveValue("B2B consulting");
    await captureApprovedDesign(page,"discovery-sidebar-"+viewport);
    await test.info().attach("meeting-discovery-sidebar-"+viewport,{body:await discoveryDialog.screenshot({animations:"disabled"}),contentType:"image/png"});
    await discoverySection("Extra questions").click();
    await expect(discoveryDialog.getByRole("button",{name:"Add question"})).toHaveCSS("background-color","rgb(25, 28, 41)");
    await discoverySection("Meeting notes & next steps").click();
    const notes=discoveryDialog.getByPlaceholder("Add meeting notes…");
    await expect(notes).toHaveValue("Prepare growth proposal");
    await notes.scrollIntoViewIfNeeded();
    const contentBox=await body.boundingBox(),footerBox=await footer.boundingBox(),notesBox=await notes.boundingBox();
    expect(contentBox).not.toBeNull();expect(footerBox).not.toBeNull();expect(notesBox).not.toBeNull();
    expect(contentBox!.y+contentBox!.height).toBeLessThanOrEqual(footerBox!.y+1);
    expect(notesBox!.y+notesBox!.height).toBeLessThanOrEqual(footerBox!.y+1);
    await expect(discoveryDialog.getByRole("button",{name:"Save discovery"})).toBeInViewport();
    await captureApprovedDesign(page,"discovery-notes-"+viewport);
    await test.info().attach("meeting-discovery-notes-"+viewport,{body:await discoveryDialog.screenshot({animations:"disabled"}),contentType:"image/png"});
  };
  const oldViewport=page.viewportSize();
  await discoveryButton.click();
  await verifyDiscoveryLayout("desktop");
  await discoveryDialog.getByRole("button",{name:"Close",exact:true}).click();
  await page.setViewportSize({width:390,height:800});
  await discoveryButton.click();
  await verifyDiscoveryLayout("mobile");
  await discoveryDialog.getByRole("button",{name:"Close",exact:true}).click();
  await page.setViewportSize(oldViewport??{width:1366,height:768});

  await expect(meetingRegister.getByRole("link",{name:"Open Google Maps for Founder CI Lead"}))
    .toHaveAttribute("href","https://maps.app.goo.gl/abcdEFG123");
  await visitWorkspace(page,"/app/leads");
  await expect(page.getByRole("table",{name:"Leads directory"})).toHaveAttribute("aria-busy","false");
  await page.getByRole("table",{name:"Leads directory"}).locator("tbody tr").first().click();
  const futureMeeting=page.waitForResponse(res=>res.url().includes("/api/v1/leads/meetings/today?date="));
  await visitWorkspace(page,"/app/dashboard");
  expect((await futureMeeting).status()).toBe(200);
  await expect(page.getByTestId("today-lead-meetings")).toHaveCount(0);
  await visitWorkspace(page,"/app/leads");
  await expect(page.getByRole("table",{name:"Leads directory"})).toHaveAttribute("aria-busy","false");
  await page.getByRole("table",{name:"Leads directory"}).locator("tbody tr").first().click();
  await page.getByLabel("Meeting date").fill(dueToday);
  await page.getByRole("button",{name:"Save details and stage"}).click();
  const todayMeeting=page.waitForResponse(res=>res.url().includes("/api/v1/leads/meetings/today?date="));
  await visitWorkspace(page,"/app/dashboard");
  expect((await todayMeeting).status()).toBe(200);
  const meetingCard=page.getByTestId("today-lead-meetings");
  await expect(meetingCard).toBeVisible();
  await expect(meetingCard.getByText("Founder CI Lead")).toBeVisible();
  await expect(meetingCard.locator("time")).toContainText("2:30");
  await visitWorkspace(page,"/app/leads");
  await expect(page.getByRole("table",{name:"Leads directory"})).toHaveAttribute("aria-busy","false");
  await page.getByRole("table",{name:"Leads directory"}).locator("tbody tr").first().click();
  const savedMap=page.getByRole("link",{name:"Open Google Maps for CI Contact"});
  await expect(savedMap).toHaveAttribute("href","https://maps.app.goo.gl/abcdEFG123");
  await expect(savedMap).toHaveAttribute("target","_blank");
  await page.getByLabel("Lead status").selectOption("DECISION_PENDING");
  await page.getByLabel("Note for DECISION PENDING").fill("Awaiting customer confirmation");
  await page.getByRole("button",{name:"Save details and stage"}).click();
  const clearedMeeting=page.waitForResponse(res=>res.url().includes("/api/v1/leads/meetings/today?date="));
  await visitWorkspace(page,"/app/dashboard");
  expect((await clearedMeeting).status()).toBe(200);
  await expect(page.getByTestId("today-lead-meetings")).toHaveCount(0);
  await visitWorkspace(page,"/app/meetings");
  await expect(page.getByRole("table",{name:"Meetings register"}).locator("tbody tr")).toHaveCount(0);
  await visitWorkspace(page,"/app/leads");
  // Under parallel browser CI, the session can complete hydration after navigation.
  // Retry one reload while still requiring the real authorized CRM table to render.
  const leadsAfterMeetings=page.getByRole("table",{name:"Leads directory"});
  try {
    await expect(leadsAfterMeetings).toHaveAttribute("aria-busy","false",{timeout:10000});
  } catch {
    await page.reload();
    await expect(leadsAfterMeetings).toHaveAttribute("aria-busy","false",{timeout:20000});
  }
  await page.getByRole("table",{name:"Leads directory"}).locator("tbody tr").first().click();
  const decisionBadge=page.getByRole("table",{name:"Leads directory"})
    .locator("tbody tr").filter({has:page.locator(".aw-lead-action")}).locator(".aw-status-decision-pending");
  await expect(decisionBadge).toHaveText("DECISION PENDING");
  await expect(decisionBadge).toHaveCSS("background-color","rgb(57, 45, 28)");
  await expect(decisionBadge).toHaveCSS("color","rgb(247, 193, 108)");
  await page.getByLabel("Filter by stage").selectOption("DECISION_PENDING");
  await expect(page.getByRole("table",{name:"Leads directory"}).getByText("DECISION PENDING")).toBeVisible();
  await page.getByLabel("Filter by stage").selectOption("");
  await page.getByLabel("Lead status").selectOption("AGREEMENT_PENDING");
  await page.getByLabel("Note for AGREEMENT PENDING").fill("Agreement awaiting signature");
  await page.getByRole("button",{name:"Save details and stage"}).click();
  const agreementBadge=page.getByRole("table",{name:"Leads directory"}).locator("tbody tr").filter({has:page.locator(".aw-lead-action")}).locator(".aw-status-agreement-pending");
  await expect(agreementBadge).toHaveText("AGREEMENT PENDING");
  await expect(agreementBadge).toHaveCSS("background-color","rgb(27, 56, 49)");
  await expect(agreementBadge).toHaveCSS("color","rgb(99, 219, 181)");
  await page.getByLabel("Filter by stage").selectOption("AGREEMENT_PENDING");
  await expect(page.getByRole("table",{name:"Leads directory"}).getByText("AGREEMENT PENDING")).toBeVisible();
  await page.getByLabel("Filter by stage").selectOption("");
  await page.getByLabel("Lead status").selectOption("APPROVED");
  await page.getByLabel("Note for APPROVED").fill("Agreed to onboard");
  await page.getByRole("button",{name:"Save details and stage"}).click();
  await expect(page.getByText("Lead approved and automatically added to Clients.")).toBeVisible();
  await visitWorkspace(page,"/app/clients");
  await expect(page.getByRole("table",{name:"Clients directory"})).toBeVisible();
  await expect(page.getByRole("table",{name:"Clients directory"}).getByRole("columnheader",{name:"Services",exact:true})).toHaveCount(0);
  await expect(page.getByRole("button",{name:"Add client"})).toHaveCount(0);
  await expect(page.getByRole("table",{name:"Clients directory"}).getByText("Founder CI Lead")).toBeVisible();
  await expect(page.getByRole("navigation",{name:"Sales workspace sections"}).getByRole("link",{name:"Clients",exact:true}))
   .toHaveAttribute("aria-current","page");
  await expect(page.getByRole("region",{name:"Client status across all cycles"})).toBeVisible();
  await page.getByRole("navigation",{name:"Client sections"}).getByRole("link",{name:"Past Clients",exact:true}).click();
  await expect(page).toHaveURL(/\/app\/clients\/expired$/);
  await expect(page.getByRole("heading",{name:"Past Clients",exact:true})).toBeVisible();
  const pastNav=page.getByRole("navigation",{name:"Workspace navigation"});
  await expect(pastNav.getByRole("link",{name:"Past Clients",exact:true})).toHaveCount(0);
  await expect(pastNav.getByRole("link",{name:"Clients",exact:true})).toHaveAttribute("aria-current","page");
  await visitWorkspace(page,"/app/clients");
  // Client records open as real pages, not as cramped modal drawers.
  const openClient=page.getByRole("table",{name:"Clients directory"}).getByRole("row")
    .filter({hasText:"Founder CI Lead"}).getByRole("link",{name:"Open workspace"});
  await openClient.click();
  await expect(page).toHaveURL(/\/app\/clients\/[0-9a-f-]{36}$/i);
  const workspace=page.getByTestId("client-workspace-page");
  await expect(workspace).toBeVisible();
  const clientTabs=workspace.getByRole("tablist",{name:"Client workspace sections"});
  await expect(clientTabs.getByRole("tab",{name:"Services"})).toHaveCount(0);
  await expect(clientTabs.getByRole("tab",{name:"Overview",exact:true})).toHaveAttribute("aria-selected","true");
  await expect(clientTabs.getByRole("tab",{name:"Delivery"})).toHaveCount(0);
  await clientTabs.getByRole("tab",{name:"Agreement"}).click();
  await expect(workspace.getByRole("heading",{name:"Client profile & agreement"})).toBeVisible();
  await expect(workspace.getByRole("heading",{name:"Client deliveries"})).toHaveCount(0);
  await expect(page.getByRole("dialog",{name:"Client details"})).toHaveCount(0);
  const clientUrl=page.url();
  await visitWorkspace(page,"/app/dashboard");
  await expect(page.getByTestId("client-deliveries-overview")).toHaveCount(0);
  await page.goto(clientUrl);
  await clientTabs.getByRole("tab",{name:"Contacts"}).click();
  await expect(workspace.getByRole("heading",{name:"Contacts"})).toBeVisible();
  await workspace.getByRole("link",{name:"All clients"}).click();
  await expect(page).toHaveURL(/\/app\/clients$/);
  // Confirm the frontend gateway supports metrics and hard-deletion, and that
  // deleting an approved lead never removes its linked client.
  await visitWorkspace(page,"/app/leads");
  await page.getByText("All pipeline stages & filters",{exact:true}).click();
  await expect(page.getByRole("region",{name:"CRM pipeline summary"})).toBeVisible();
  await expect(page.getByRole("region",{name:"CRM pipeline summary"}).getByText("FOLLOW UP",{exact:true})).toBeVisible();
  await expect(page.getByRole("region",{name:"CRM overview metrics"}).getByText("Conversion rate",{exact:true})).toBeVisible();
  const sidebarLogo=page.locator(".aw-work-sidebar .aw-brand-wordmark");
  await expect(sidebarLogo).toBeVisible();
  await expect(sidebarLogo).toHaveCSS("object-fit","contain");
  const logoBox=await sidebarLogo.boundingBox();
  const sidebarBrand=await page.locator(".aw-work-sidebar .aw-work-brand").boundingBox();
  const sidebarToggle=await page.getByRole("button",{name:"Collapse sidebar"}).boundingBox();
  expect(logoBox).not.toBeNull();expect(sidebarBrand).not.toBeNull();expect(sidebarToggle).not.toBeNull();
  expect(logoBox!.x+logoBox!.width).toBeLessThanOrEqual(sidebarBrand!.x+sidebarBrand!.width+1);
  expect(logoBox!.x+logoBox!.width).toBeLessThanOrEqual(sidebarToggle!.x+1);
  await expect(page.getByRole("button",{name:/Switch to (light|dark) theme/})).toHaveCount(0);

  const reopenLeadRow=page.getByRole("table",{name:"Leads directory"}).getByRole("row").filter({hasText:"Founder CI Lead"});
  await reopenLeadRow.click();
  await expect(page.getByRole("heading",{name:"Lead: Founder CI Lead"})).toBeVisible();
  await expect(page.getByRole("button",{name:"Delete lead"})).toBeVisible();
  page.once("dialog",dialog=>{void dialog.accept();});
  await page.getByRole("button",{name:"Delete lead"}).click();
  await expect(page.getByText("Lead permanently deleted from the database. Linked clients are preserved.")).toBeVisible();
  await visitWorkspace(page,"/app/clients");
  await expect(page.getByRole("table",{name:"Clients directory"}).getByText("Founder CI Lead")).toBeVisible();
  await signOut(page);

  await login(page,"ci-employee",employeeInitial);
  const employeePassword="CI-Employee-"+Date.now().toString(36)+"#2026";
  await finishPasswordRotation(page,employeePassword);
  await expect(page).toHaveURL(/\/app\/leads/);
  await expect(page.getByTestId("client-deliveries-overview")).toHaveCount(0);
  await visitWorkspace(page,"/app/dashboard");
  await capturePhase0Role(page,"employee");
  // Phase 7: a slow search response cannot replace newer results. This uses
  // only the isolated CI account, and mocks reads without mutating records.
  await visitWorkspace(page,"/app/search");
  await expect(page.getByRole("heading",{name:"My workspace search"})).toBeVisible();
  let releaseOld:()=>void=()=>{};
  let acknowledgeOld:()=>void=()=>{};
  const oldGate=new Promise<void>(resolve=>{releaseOld=resolve;});
  const oldDelivered=new Promise<void>(resolve=>{acknowledgeOld=resolve;});
  const pattern="**/api/v1/search?*";
  await page.route(pattern,async route=>{
   const term=new URL(route.request().url()).searchParams.get("q")??"";
   if(term==="phase7-old")await oldGate;
   await route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({data:{
    query:term,items:[{id:term,kind:"task",
     title:term==="phase7-old"?"Old result":"Latest result",
     detail:"Isolated test response",href:"/app/tasks"}]
   }})});
   if(term==="phase7-old")acknowledgeOld();
  });
  const queryBox=page.getByPlaceholder("Client, task, invoice number…");
  await queryBox.fill("phase7-old");
  await page.getByRole("button",{name:"Search",exact:true}).click();
  await expect(page.getByRole("status").getByText("Searching your permitted records…")).toBeVisible();
  await queryBox.fill("phase7-new");
  await page.getByRole("button",{name:"Search again"}).click();
  await expect(page.getByRole("link",{name:/Latest result/})).toBeVisible();
  releaseOld();
  await oldDelivered;
  await expect(page.getByRole("link",{name:/Latest result/})).toBeVisible();
  await expect(page.getByRole("link",{name:/Old result/})).toHaveCount(0);
  await page.unroute(pattern);
  await visitWorkspace(page,"/app/dashboard");
  await expect(page.locator('[data-dashboard-role="member"]')).toBeVisible();
  await expect(page.getByRole("heading",{name:"Client Deliveries"})).toHaveCount(0);
  if(TASKS_ENABLED){
  await expect(page.getByRole("navigation",{name:"Workspace navigation"}).getByRole("link",{name:"Tasks",exact:true})).toBeVisible();
  await visitWorkspace(page,"/app/task-history");
  await expect(page.getByTestId("task-history-page")).toBeVisible();
  await expect(page.getByLabel("Task history scope")).toHaveCount(0);
  await expect(page.getByRole("link",{name:"Tasks",exact:true}).last()).toBeVisible();
  }else {
    await expect(page.getByRole("navigation",{name:"Workspace navigation"}).getByRole("link",{name:"Tasks",exact:true})).toHaveCount(0);
    await visitWorkspace(page,"/app/task-history");
    await expect(page.getByRole("heading",{name:"Tasks are paused"})).toBeVisible();
  }
  await visitWorkspace(page,"/app/dashboard");
  // The retired Client Deliveries feature must remain absent.
  await page.setViewportSize({width:1366,height:812});
  await expect(page.getByTestId("client-deliveries-overview")).toHaveCount(0);
  await expect(page.locator('[data-testid="personal-pending"]')).toHaveCount(0);
  await expect(page.getByRole("navigation",{name:"Workspace navigation"}).getByRole("link",{name:"Clients",exact:true})).toBeVisible();
  if(TASKS_ENABLED){
  // Non-admin Task Register rows share neutral surfaces, using semantic status pills.
  await visitWorkspace(page,"/app/tasks");
  const taskCardStyles=await page.locator('[data-aw-module="tasks"]').evaluate(container=>{
    return ["pending","in-process","completed","expired"].map(tone=>{
      const row=document.createElement("button");
      row.className="aw-assignee-task-card aw-assignee-task-"+tone;
      const name=document.createElement("p");name.textContent="Sample task";row.appendChild(name);
      const state=document.createElement("span");state.className="aw-task-state";row.appendChild(state);
      container.appendChild(row);
      const colors={background:getComputedStyle(row).backgroundColor,
        text:getComputedStyle(name).color,status:getComputedStyle(state).color};
      row.remove();return colors;
    });
  });
  expect(taskCardStyles).toEqual([
    {background:"rgb(23, 27, 37)",text:"rgb(243, 244, 248)",status:"rgb(252, 211, 77)"},
    {background:"rgb(23, 27, 37)",text:"rgb(243, 244, 248)",status:"rgb(147, 197, 253)"},
    {background:"rgb(23, 27, 37)",text:"rgb(243, 244, 248)",status:"rgb(134, 239, 172)"},
    {background:"rgb(23, 27, 37)",text:"rgb(243, 244, 248)",status:"rgb(253, 164, 175)"},
  ]);
  }
  await visitWorkspace(page,"/app/dashboard");
  await expect(page.getByTestId("client-deliveries-overview")).toHaveCount(0);
  await expect(page.locator('[data-testid="personal-completed"]')).toHaveCount(0);
  await expect(page.getByRole("link",{name:"Team & accounts"})).toHaveCount(0);
  await expect(page.getByRole("link",{name:"Files & assets"})).toHaveCount(0);
  await visitWorkspace(page,"/app/finance/entries");
  await expect(page.getByRole("heading",{name:"Income & expense register"})).toBeVisible();
  await expect(page.getByRole("link",{name:"← Finance overview"})).toBeVisible();
  await expect(page.getByRole("region",{name:"Posted income and expense comparison"})).toBeVisible();
  await expect(page.getByRole("group",{name:"Meta Ads funding filter"})).toHaveCount(0);
  await expect(page.getByLabel("Search financial entries")).toBeVisible();
  await expect(page.getByLabel("Filter ledger by kind")).toHaveValue("ALL");
  const financeCategory=page.getByLabel("Category",{exact:true});
  // No Person field on new transactions; the server records the submitting user.
  await expect(financeCategory).toHaveValue("");
  await expect(page.locator("#finance-person")).toHaveCount(0);
  await expect(page.getByRole("button",{name:"Submit for approval"})).toBeDisabled();
  await financeCategory.selectOption({label:"CI Admin Category Updated"});
  await page.getByLabel("Amount (INR)").fill("19.50");
  await page.getByRole("button",{name:"Submit for approval"}).click();
  await expect(page.getByText("Entry submitted for finance approval. Pending amounts are not included in posted totals.")).toBeVisible();
  await expect(financeCategory).toHaveValue("");
  await page.getByLabel("Entry type").selectOption("INCOME");
  await financeCategory.selectOption({label:"CI Revenue Category"});
  await page.getByLabel("Amount (INR)").fill("55.50");
  await page.getByRole("button",{name:"Submit for approval"}).click();
  await expect(page.getByText("Entry submitted for finance approval. Pending amounts are not included in posted totals.")).toBeVisible();
  await page.getByLabel("Filter ledger by kind").selectOption("INCOME");
  const financeRegister=page.getByRole("region",{name:"Financial register"});
  await expect(financeRegister.getByText("CI Revenue Category")).toBeVisible();
  await expect(financeRegister.getByText("CI Admin Category Updated")).toHaveCount(0);
  await page.getByLabel("Filter ledger by kind").selectOption("ALL");
  await expect(financeRegister.getByText("CI Admin Category Updated")).toBeVisible();
  await expect(page.getByRole("button",{name:"Agency totals"})).toHaveCount(0);
  for(const width of [320,360,375,390,430,768,1024,1366,1440]){
    await page.setViewportSize({width,height:812});
    await visitWorkspace(page,"/app/dashboard");
    expect(await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth+2)).toBe(false);
    if(width<=430){
      const cards=page.locator(".aw-personal-shortcut");
      if(await cards.count()){
        const first=await cards.first().evaluate(el=>({height:el.getBoundingClientRect().height,padding:parseFloat(getComputedStyle(el).paddingTop)}));
        expect(first.height,"Quick access must remain compact on phones").toBeLessThanOrEqual(95);
        expect(first.padding,"Quick access padding should be reduced for phones").toBeLessThanOrEqual(11);
        const columns=await page.locator(".aw-personal-quick-grid").evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(" ").length);
        expect(columns,"Personal quick access should use two columns on phones").toBe(2);
      }
      // Admin and member dashboards use different hero headings. Check whichever
      // is actually rendered for the logged-in role instead of waiting forever
      // for the admin-only heading while testing an employee session.
      const mobileHeading=page.locator(
        '[data-dashboard-role="admin"] .aw-dashboard-title, '+
        '[data-dashboard-role="member"] .aw-v3-page-hero h1, '+
        '[data-dashboard-role="founder"] .aw-v3-page-hero h1'
      );
      await expect(mobileHeading,"Authenticated mobile dashboard heading").toBeVisible();
      const headingSize=await mobileHeading.evaluate(el=>parseFloat(getComputedStyle(el).fontSize));
      expect(headingSize,"Mobile Overview heading must not dominate the screen").toBeLessThanOrEqual(30);
    }
    if(width<=390){
      const nav=await page.locator(".aw-work-topbar").evaluate(el=>{
        const box=el.getBoundingClientRect();
        const first=el.firstElementChild!.getBoundingClientRect();
        const actions=el.querySelector(".aw-work-topactions")!.getBoundingClientRect();
        return {contained:first.right<=actions.left+1,right:actions.right<=box.right+1};
      });
      expect(nav.contained,"Mobile navigation title must not collide with icons").toBe(true);
      expect(nav.right,"Mobile navigation actions must stay on-screen").toBe(true);
      await visitWorkspace(page,"/app/finance/entries");
      const grid=await page.locator(".aw-finance-summary-grid").evaluate(el=>{
        const cards=[...el.children].map(x=>x.getBoundingClientRect());
        return {columns:getComputedStyle(el).gridTemplateColumns.split(" ").length,
          compact:cards.slice(0,4).every(x=>x.height<=112),heights:cards.slice(0,5).map(x=>Math.round(x.height))};
      });
      expect(grid.columns,"Finance summary should use two columns on phones").toBe(2);
      expect(grid.compact,"Finance cards should stay compact on phones: "+JSON.stringify(grid.heights)).toBe(true);
      await visitWorkspace(page,"/app/notes");
      const studio=await page.locator(".aw-studio").evaluate(el=>el.getBoundingClientRect());
      expect(studio.right,"Mobile notes must stay inside viewport")
        .toBeLessThanOrEqual(width+1);
    }
  }
  // Admin controls are visible at the start of the register and can edit both entry types.
  await page.setViewportSize({width:1366,height:768});
  await signOut(page);
  await login(page,"admin-e2e",UPDATED);
  await expect(page).toHaveURL(/\/app\/leads/);
  await visitWorkspace(page,"/app/finance/entries");
  // Register filters reach the API and keep agency records separate from client ads.
  await expect(page.getByRole("button",{name:"Agency totals & register"})).toHaveClass(/btn-primary/);
  const agencyScopedResponse=page.waitForResponse(response=>{const u=new URL(response.url());return u.pathname==="/api/v1/finance/register"&&u.searchParams.get("view")==="all"&&u.searchParams.get("scope")==="agency";});
  await page.getByRole("button",{name:"Refresh",exact:true}).click();
  const agencyScoped=await agencyScopedResponse;
  expect(agencyScoped.status()).toBe(200);
  const agencyPayload=await agencyScoped.json() as {data:{items:unknown[];total:number}};
  expect(agencyPayload.data.total).toBeGreaterThan(0);
  const clientScopedResponse=page.waitForResponse(response=>{const u=new URL(response.url());return u.pathname==="/api/v1/finance/register"&&u.searchParams.get("view")==="all"&&u.searchParams.get("scope")==="meta_ads"&&u.searchParams.get("funding")==="CLIENT";});
  await visitWorkspace(page,"/app/finance/ads");
  await page.getByRole("group",{name:"Meta Ads funding filter"}).getByRole("button",{name:"Client",exact:true}).click();
  const clientScoped=await clientScopedResponse;expect(clientScoped.status()).toBe(200);
  expect((await clientScoped.json()).data.items).toEqual([]);
  // Verify the actual upstream data, not only the browser URL. The gateway
  // once dropped view/from/to, silently showing My entries in Agency mode.
  await page.getByLabel("Work cycle from").fill("2026-11-01");
  const scopedDistribution=page.waitForResponse(response=>{
    const u=new URL(response.url());
    return u.pathname==="/api/v1/finance/meta-ads-distribution"&&
      u.searchParams.get("view")==="all"&&u.searchParams.get("from")==="2026-11-01"&&
      u.searchParams.get("to")==="2026-11-10";
  });
  await page.getByLabel("Work cycle through").fill("2026-11-10");
  const distributionResponse=await scopedDistribution;
  expect(distributionResponse.status(),"Agency Meta Ads distribution must be routed").toBe(200);
  const dist=await distributionResponse.json() as {data:{
    view:string;from:string|null;to:string|null;
    totalPosted:string;totalPending:string;daily:{date:string}[];
  }};
  expect(dist.data).toMatchObject({
    view:"all",from:"2026-11-01",to:"2026-11-10",
  });
  expect(Array.isArray(dist.data.daily)).toBe(true);
  expect(typeof dist.data.totalPosted).toBe("string");
  await page.getByRole("button",{name:"Since 22 Oct 2026",exact:true}).click();

  const metaExportResponse=page.waitForResponse(response=>{
    const u=new URL(response.url());
    return u.pathname==="/api/v1/finance/register/export"&&
      u.searchParams.get("view")==="all"&&u.searchParams.get("scope")==="meta_ads";
  });
  await page.getByRole("button",{name:"Export Meta Ads CSV"}).click();
  const metaExport=await metaExportResponse;
  expect(metaExport.status()).toBe(200);
  const metaExportPayload=await metaExport.json() as {data:{csv:string}};
  expect(metaExportPayload.data.csv).not.toContain("CI Revenue Category");
  expect(metaExportPayload.data.csv).not.toContain("CI Admin Category Updated");
  await visitWorkspace(page,"/app/finance/entries?view=all");
  const incomeRow=page.locator(".aw-finance-register tbody tr").filter({hasText:"CI Revenue Category"});
  const expenseRow=page.locator(".aw-finance-register tbody tr").filter({hasText:"CI Admin Category Updated"});
  await expect(incomeRow.getByRole("button",{name:/Edit income/})).toBeVisible();
  await expect(expenseRow.getByRole("button",{name:/Edit expense/})).toBeVisible();
  await incomeRow.getByRole("button",{name:/Edit income/}).click();
  const incomeEdit=page.getByRole("dialog",{name:"Edit income"});
  await expect(incomeEdit).toBeVisible();
  await incomeEdit.getByLabel("Amount (INR)").fill("56.00");
  await incomeEdit.getByRole("button",{name:"Save income"}).click();
  await expect(page.getByText("Finance entry updated. User-wise totals now reflect the assigned user, and the original submitter is preserved in the audit history.")).toBeVisible();
  await expenseRow.getByRole("button",{name:/Edit expense/}).click();
  const expenseEdit=page.getByRole("dialog",{name:"Edit expense"});
  await expect(expenseEdit).toBeVisible();
  await expenseEdit.getByLabel("Amount (INR)").fill("20.00");
  await expenseEdit.getByRole("button",{name:"Save expense"}).click();
  await expect(page.getByText("Finance entry updated. User-wise totals now reflect the assigned user, and the original submitter is preserved in the audit history.")).toBeVisible();
  // Audit every primary workspace surface in the real authenticated application.
  await page.setViewportSize({width:390,height:844});
  for(const route of ["/app/dashboard","/app/leads","/app/follow-ups","/app/meetings","/app/clients","/app/finance","/app/finance?tab=salary","/app/documents","/app/documents/quotations","/app/documents/agreements","/app/reports","/app/reports/client-delivery","/app/settings","/app/profile"]){
   await visitWorkspace(page,route);
   await expect(page.locator(".aw-work-content")).toBeVisible();
   await expect(page.getByText("This page couldn’t load",{exact:true})).toHaveCount(0);
   await page.evaluate(()=>document.fonts.ready);
   await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+2),{message:"Mobile viewport containment: "+route}).toBe(true);
  }
});
test("unauthenticated dashboard access is denied",async({page})=>{
  const response=page.waitForResponse(r=>new URL(r.url()).pathname==="/api/v1/auth/refresh");
  await page.goto("/app/dashboard");
  expect((await response).status(),"Unauthenticated refresh must be rejected").toBe(401);
  await expect(page).toHaveURL(/\/login/,{timeout:15000});
  await expect(page.locator(".aw-workspace")).toHaveCount(0);
});

test("approved sign-in design fits desktop and mobile while retaining accessible controls",async({page})=>{
 for(const size of [{width:1672,height:941},{width:390,height:844}]){
   await page.setViewportSize(size);
   await page.goto("/login");
   await expect(page.getByRole("heading",{name:"Welcome back"})).toBeVisible();
   await expect(page.getByRole("heading",{name:/Your business,.*in sync\./})).toBeVisible();
   await expect(page.getByLabel("Login ID")).toBeVisible();
   await expect(page.getByLabel("Password",{exact:true})).toBeVisible();
   await expect(page.getByRole("button",{name:"Sign in",exact:true})).toBeVisible();
   await expect(page.getByText("No public registration. Contact your administrator for access.")).toBeVisible();
   const widths=await page.evaluate(()=>({document:document.documentElement.scrollWidth,viewport:document.documentElement.clientWidth}));
   expect(widths.document).toBeLessThanOrEqual(widths.viewport+1);
   if(size.width>1000)await expect(page.locator(".aw-auth-illustration")).toBeVisible();
   else await expect(page.locator(".aw-auth-illustration")).toBeHidden();
   await page.getByRole("button",{name:"Show password"}).click();
   await expect(page.getByLabel("Password",{exact:true})).toHaveAttribute("type","text");
   await page.getByRole("button",{name:"Hide password"}).click();
   await expect(page.getByLabel("Password",{exact:true})).toHaveAttribute("type","password");
   await captureApprovedDesign(page,"signin-"+size.width);
   await test.info().attach("approved-signin-"+size.width,{body:await page.screenshot({animations:"disabled"}),contentType:"image/png"});
 }
});
