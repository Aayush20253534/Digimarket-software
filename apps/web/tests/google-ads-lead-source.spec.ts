import {expect,test} from "@playwright/test";

test("Google Ads is available to create, edit and filter leads in the rendered workspace",async({page})=>{
 const id="00000000-0000-4000-8000-000000000001";
 const now="2026-12-30T10:00:00Z";
 let lead:Record<string,unknown>|null=null;
 let lastFilter:string|null=null;
 const writes:string[]=[];
 const assignRequests:string[]=[];
 await page.clock.setFixedTime(new Date(now));
 await page.route("**/api/v1/**",async route=>{
  const req=route.request(),url=new URL(req.url()),path=url.pathname.slice(7);
  let data:unknown=[];
  if(path==="/leads/assignees"||path.endsWith("/assign"))assignRequests.push(path);
  if(path==="/auth/refresh")data={next:"SIGNED_IN",accessToken:"test",user:{id:"user",organizationId:"org",loginId:"test",displayName:"Test Founder",status:"ACTIVE",mustChangePassword:false}};
  else if(path==="/me")data={userId:"user",organizationId:"org",roles:["FOUNDER"],permissions:["leads.read","leads.create","leads.update","leads.assign","reports.business.read"]};
  else if(path==="/notifications")data={items:[],unreadCount:0};
  else if(path==="/notifications/push-key")data={publicKey:null};
  else if(path==="/messages/users")data={items:[]};
  else if(path==="/leads"&&req.method()==="POST"){
   const body=req.postDataJSON();writes.push(body.source);
   lead={id,businessName:"Lead "+body.phone,phone:body.phone,contactName:null,businessType:null,location:null,googleMapsUrl:null,websiteUrl:null,instagramUrl:null,source:body.source,status:"PENDING",stageNote:"",temperature:"UNCLASSIFIED",assignedToId:"old-user",assignee:{displayName:"Former Lead Owner"},createdById:"user",nextFollowUpAt:null,meetingAt:null,version:1,createdAt:now,updatedAt:now,canEdit:true,activities:[]};data=lead;
  }else if(path==="/leads"){
   lastFilter=url.searchParams.get("source");
   const items=lead&&(!lastFilter||lead.source===lastFilter)?[lead]:[];
   data={items,total:items.length,nextCursor:null};
  }else if(path==="/leads/"+id){
   if(req.method()==="PUT"){const body=req.postDataJSON();writes.push(body.source);lead={...lead,...body,version:2};}
   data=lead;
  }else if(path==="/leads/metrics")data={total:lead?1:0,pending:lead?1:0,yetToCall:0,meetingProcess:0,decisionPending:0,agreementPending:0,followUp:0,approved:0,rejected:0,converted:0,callNotPicking:0,callBusy:0,conversionRatePercent:0};
  else if(path==="/reports/leads")data={trends:{daily:[]},sources:[{name:"META_LEADS",total:0},{name:"COLD_CALL",total:0},{name:"REFERRAL",total:0},{name:"OTHER",total:0},{name:"GOOGLE_ADS",total:lead?.source==="GOOGLE_ADS"?1:0}]};
  await route.fulfill({json:{data}});
 });
 await page.setViewportSize({width:1366,height:768});
 await page.goto("/app/leads");
 await page.getByRole("button",{name:"Add lead"}).click();
 const dialog=page.getByRole("dialog",{name:"Add lead"});
 await expect(dialog.getByRole("option",{name:"Google Ads",exact:true})).toHaveCount(1);
 await dialog.getByLabel("Phone number").fill("9000000001");
 await dialog.getByLabel("Lead source").selectOption("GOOGLE_ADS");
 await page.screenshot({path:"test-results/google-ads-add-desktop.png"});
 await dialog.getByRole("button",{name:"Add to PENDING"}).click();
 await expect(page.getByText(/Source: Google Ads/)).toBeVisible();
 const register=page.getByRole("table",{name:"Leads directory"});
 await expect(register.getByRole("columnheader",{name:"Owner",exact:true})).toHaveCount(0);
 await expect(page.getByText("Former Lead Owner",{exact:true})).toHaveCount(0);
 await expect(page.getByLabel("Assigned owner")).toHaveCount(0);
 await expect(page.getByRole("button",{name:"Update owner"})).toHaveCount(0);
 await expect(register.locator("thead th")).toHaveCount(11);
 await expect(register.locator("tbody tr").first().locator("td")).toHaveCount(11);
 expect(assignRequests).toEqual([]);
 await register.scrollIntoViewIfNeeded();
 await page.screenshot({path:"test-results/lead-no-owner-desktop.png"});
 await page.setViewportSize({width:390,height:844});
 await expect(register.getByRole("columnheader",{name:"Owner",exact:true})).toHaveCount(0);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1)).toBeTruthy();
 await register.scrollIntoViewIfNeeded();
 await page.screenshot({path:"test-results/lead-no-owner-mobile.png"});
 await page.setViewportSize({width:1366,height:768});
 await expect(page.locator("#edit-source")).toHaveValue("GOOGLE_ADS");
 await page.getByRole("button",{name:"Save details and stage"}).click();
 await expect.poll(()=>writes).toEqual(["GOOGLE_ADS","GOOGLE_ADS"]);
 await page.getByLabel("Filter by lead source").selectOption("GOOGLE_ADS");
 await expect.poll(()=>lastFilter).toBe("GOOGLE_ADS");
 await page.reload();
 await expect(page.getByLabel("Filter by lead source")).toHaveValue("GOOGLE_ADS");
 await expect.poll(()=>lastFilter).toBe("GOOGLE_ADS");
 await page.screenshot({path:"test-results/google-ads-filter-desktop.png"});
 await page.setViewportSize({width:390,height:844});
 await page.getByRole("button",{name:"Add lead"}).click();
 await dialog.getByLabel("Lead source").selectOption("GOOGLE_ADS");
 const rect=await dialog.boundingBox();
 expect(rect!.x).toBeGreaterThanOrEqual(0);
 expect(rect!.x+rect!.width).toBeLessThanOrEqual(391);
 await page.screenshot({path:"test-results/google-ads-add-mobile.png"});
});
