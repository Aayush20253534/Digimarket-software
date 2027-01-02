import {expect,test} from "@playwright/test";

test("completed meeting history spans cycles and opens historical discovery without edits",async({page})=>{
 const rows=[
  {id:"older-event",leadId:"older-lead",createdAt:"2026-12-15T08:00:00Z",note:"Prepare proposal",metadata:{scheduledAt:"2026-12-15T07:00:00Z",meetingOutcome:"STAGE_CHANGED",toStatus:"DECISION_PENDING"},lead:{businessName:"Previous cycle business",contactName:"Test contact",status:"APPROVED"}},
  {id:"newer-event",leadId:"newer-lead",createdAt:"2027-01-02T08:00:00Z",note:"Discuss next steps",metadata:{scheduledAt:"2027-01-02T07:00:00Z",meetingOutcome:"FOLLOW_UP"},lead:{businessName:"Current cycle business",contactName:"Test contact",status:"FOLLOW_UP"}},
 ];
 const queries:URLSearchParams[]=[];
 await page.clock.setFixedTime(new Date("2027-01-02T10:00:00Z"));
 await page.route("**/api/v1/**",async route=>{
  const req=route.request(),url=new URL(req.url()),path=url.pathname.slice(7);
  let data:unknown=[];
  if(path==="/auth/refresh")data={next:"SIGNED_IN",accessToken:"test",user:{id:"user",organizationId:"org",loginId:"test",displayName:"Test Founder",status:"ACTIVE",mustChangePassword:false}};
  else if(path==="/me")data={userId:"user",organizationId:"org",roles:["FOUNDER"],permissions:["leads.read","leads.update"]};
  else if(path==="/notifications")data={items:[],unreadCount:0};
  else if(path==="/notifications/push-key")data={publicKey:null};
  else if(path==="/leads/meetings/completed"){
   const q=url.searchParams;queries.push(q);
   const items=rows.filter(r=>(!q.get("from")||r.createdAt.slice(0,10)>=q.get("from")!)&&(!q.get("to")||r.createdAt.slice(0,10)<=q.get("to")!)&&(!q.get("q")||r.lead.businessName.toLowerCase().includes(q.get("q")!.toLowerCase())));
   data={items,total:items.length,nextCursor:null};
  }else if(path==="/leads/older-lead/meeting-discovery"){
   expect(url.searchParams.get("scheduledAt")).toBe("2026-12-15T07:00:00.000Z");
   data={revision:"record",updatedAt:"2026-12-15T08:00:00Z",canEdit:true,data:{answers:[{id:"scope",answer:"Commercial kitchen installations"}],customQuestions:[{question:"Preferred material",answer:"Steel"}],notes:"Prepare proposal and follow up"}};
  }
  await route.fulfill({json:{data}});
 });
 await page.setViewportSize({width:1366,height:768});
 await page.goto("/app/completed-meetings");
 const nav=page.getByRole("navigation",{name:"Workspace navigation"});
 await expect(nav.getByRole("link",{name:"Completed Meetings",exact:true})).toHaveAttribute("aria-current","page");
 const table=page.getByRole("table",{name:"Completed meetings",exact:true});
 await expect(table.getByText("Previous cycle business")).toBeVisible();
 await expect(table.getByText("Current cycle business")).toBeVisible();
 await expect(table.getByText("CRM stage change")).toBeVisible();
 expect(queries.at(-1)?.has("from")).toBeFalsy();
 await page.screenshot({path:"test-results/completed-meetings-desktop.png"});
 await page.getByLabel("Completed meeting cycle").selectOption("2027-01");
 await expect(table.getByText("Previous cycle business")).toHaveCount(0);
 await expect(table.getByText("Current cycle business")).toBeVisible();
 expect(queries.at(-1)?.get("from")).toBe("2027-01-01");
 expect(queries.at(-1)?.get("to")).toBe("2027-01-31");
 await page.getByLabel("Completed meeting cycle").selectOption("2026-11");
 await expect(table.getByText("Previous cycle business")).toBeVisible();
 expect(queries.at(-1)?.get("to")).toBe("2026-12-31");
 await page.getByRole("button",{name:"View saved form for Previous cycle business"}).click();
 const dialog=page.getByRole("dialog",{name:"Discovery questions"});
 await expect(dialog.getByRole("textbox",{name:/Services & scope/})).toHaveValue("Commercial kitchen installations");
 await expect(dialog.getByRole("textbox",{name:/Services & scope/})).toHaveAttribute("readonly","");
 await expect(dialog.getByRole("button",{name:"Save discovery"})).toHaveCount(0);
 await dialog.getByRole("button",{name:"Extra questions",exact:true}).click();
 await expect(dialog.getByRole("textbox",{name:"Question 1"})).toHaveValue("Preferred material");
 await dialog.getByRole("button",{name:"Meeting notes & next steps",exact:true}).click();
 await expect(dialog.getByRole("textbox",{name:"Meeting notes"})).toHaveValue("Prepare proposal and follow up");
 await page.screenshot({path:"test-results/completed-meetings-form.png"});
 await dialog.getByRole("button",{name:"Close",exact:true}).last().click();
 await page.getByRole("button",{name:"Total",exact:true}).click();
 await expect(table.getByText("Current cycle business")).toBeVisible();
 await page.getByLabel("Search completed meetings").fill("Previous");
 await expect(table.getByText("Current cycle business")).toHaveCount(0);
 await page.getByRole("button",{name:"Clear search"}).click();
 await expect(table.getByText("Current cycle business")).toBeVisible();
 await page.setViewportSize({width:390,height:844});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1)).toBeTruthy();
 await page.screenshot({path:"test-results/completed-meetings-mobile.png"});
});
