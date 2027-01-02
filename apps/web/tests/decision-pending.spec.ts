import {expect,test} from "@playwright/test";

test("Decision Pending sidebar view spans all cycles, preserves the stage on filter reset, and remains usable on mobile",async({page})=>{
 const now="2027-01-02T10:00:00Z";
 const rows=[
  {id:"older",businessName:"Older decision",createdAt:"2026-12-10T10:00:00Z",status:"DECISION_PENDING",source:"GOOGLE_ADS"},
  {id:"newer",businessName:"Current decision",createdAt:now,status:"DECISION_PENDING",source:"META_LEADS"},
  {id:"other",businessName:"Other stage",createdAt:now,status:"FOLLOW_UP",source:"META_LEADS"},
 ].map(row=>({...row,contactName:null,phone:null,businessType:null,location:null,googleMapsUrl:null,websiteUrl:null,instagramUrl:null,temperature:"UNCLASSIFIED",stageNote:"",createdById:"user",nextFollowUpAt:null,meetingAt:null,version:1,canEdit:true,activities:[]}));
 const queries:URLSearchParams[]=[];
 await page.clock.setFixedTime(new Date(now));
 await page.route("**/api/v1/**",async route=>{
  const req=route.request(),url=new URL(req.url()),path=url.pathname.slice(7);
  let data:unknown=[];
  if(path==="/auth/refresh")data={next:"SIGNED_IN",accessToken:"test",user:{id:"user",organizationId:"org",loginId:"test",displayName:"Test Founder",status:"ACTIVE",mustChangePassword:false}};
  else if(path==="/me")data={userId:"user",organizationId:"org",roles:["FOUNDER"],permissions:["leads.read","leads.update","leads.create"]};
  else if(path==="/notifications")data={items:[],unreadCount:0};
  else if(path==="/notifications/push-key")data={publicKey:null};
  else if(path==="/messages/users")data={items:[]};
  else if(path==="/leads"){
   const q=url.searchParams;queries.push(q);
   const items=rows.filter(row=>(!q.get("cycle")||row.createdAt.startsWith(q.get("cycle")!))&&(!q.get("stage")||row.status===q.get("stage"))&&(!q.get("source")||row.source===q.get("source")));
   data={items,total:items.length,nextCursor:null};
  }else if(path.startsWith("/leads/")&&path!=="/leads/metrics"){
   const row=rows.find(x=>x.id===path.slice(7));
   if(row&&req.method()==="PUT"){Object.assign(row,req.postDataJSON(),{version:2});}
   data=row;
  }else if(path==="/leads/metrics")data={total:3,pending:0,yetToCall:0,meetingProcess:0,decisionPending:2,agreementPending:0,followUp:1,approved:0,rejected:0,converted:0,callNotPicking:0,callBusy:0,conversionRatePercent:0};
  await route.fulfill({json:{data}});
 });
 await page.setViewportSize({width:1366,height:768});
 await page.goto("/app/leads");
 const nav=page.getByRole("navigation",{name:"Workspace navigation"});
 await expect(page.getByLabel("Lead cycle")).toHaveValue("2027-01");
 await nav.getByRole("link",{name:"Decision Pending",exact:true}).click();
 await expect(page.getByRole("heading",{name:"Decision Pending",exact:true})).toBeVisible();
 await expect(nav.getByRole("link",{name:"Decision Pending",exact:true})).toHaveAttribute("aria-current","page");
 await expect(nav.getByRole("link",{name:"Leads CRM",exact:true})).not.toHaveAttribute("aria-current","page");
 const table=page.getByRole("table",{name:"Leads directory"});
 await expect(table.getByText("Older decision",{exact:true})).toBeVisible();
 await expect(table.getByText("Current decision",{exact:true})).toBeVisible();
 await expect(table.getByText("Other stage",{exact:true})).toHaveCount(0);
 await expect(page.getByLabel("Lead cycle")).toHaveCount(0);
 await expect(page.getByLabel("Filter by stage")).toHaveCount(0);
 expect(queries.at(-1)?.get("stage")).toBe("DECISION_PENDING");
 expect(queries.at(-1)?.has("cycle")).toBe(false);
 await page.screenshot({path:"test-results/decision-pending-desktop.png"});
 await page.getByLabel("Filter by lead source").selectOption("GOOGLE_ADS");
 await expect(table.getByText("Current decision",{exact:true})).toHaveCount(0);
 await page.getByRole("button",{name:"Clear filters"}).click();
 await expect(table.getByText("Current decision",{exact:true})).toBeVisible();
 await expect(table.getByText("Other stage",{exact:true})).toHaveCount(0);
 await page.reload();
 await expect(table.getByText("Older decision",{exact:true})).toBeVisible();
 await table.getByText("Older decision",{exact:true}).click();
 await expect(page.getByRole("heading",{name:"Lead: Older decision"})).toBeVisible();
 await page.locator("#edit-stage").selectOption("AGREEMENT_PENDING");
 await page.getByRole("button",{name:"Save details and stage"}).click();
 await expect(table.getByText("Older decision",{exact:true})).toHaveCount(0);
 await expect(page.getByRole("heading",{name:"Lead: Older decision"})).toHaveCount(0);
 await expect(table.getByText("Current decision",{exact:true})).toBeVisible();
 await page.setViewportSize({width:390,height:844});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1)).toBeTruthy();
 await page.getByRole("button",{name:"Open menu"}).click();
 await expect(page.getByRole("dialog",{name:"Workspace mobile navigation"}).getByRole("link",{name:"Decision Pending",exact:true})).toBeVisible();
 await page.screenshot({path:"test-results/decision-pending-mobile-nav.png"});
 await page.getByRole("button",{name:"Close menu"}).click();
 await page.evaluate(()=>window.scrollTo(0,0));
 await page.screenshot({path:"test-results/decision-pending-mobile.png"});
 await page.goto("/app/leads");
 await expect(page.getByLabel("Lead cycle")).toHaveValue("2027-01");
 await expect(page.getByLabel("Filter by stage")).toHaveValue("");
});
