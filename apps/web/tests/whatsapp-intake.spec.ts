import {expect,test} from "@playwright/test";
test("classifies WhatsApp intake separately from CRM and offers review on mobile and desktop",async({page})=>{
 const now="2027-01-01T10:00:00Z";
 type Row={id:string;normalizedPhone:string;source:string;intent:string;resolution:string;method:string;reason:string;preview:string;adId:string|null;campaignId:string|null;evidence:string|null;leadId:string|null;lastSeenAt:string;version:number;triageState?:string;triageTurns?:number};
 let rows:Row[]=[{id:"00000000-0000-4000-8000-000000000001",normalizedPhone:"919000000001",source:"META_VERIFIED",intent:"ENQUIRY",resolution:"ACCEPTED",method:"RULE",reason:"Ad-attributed request for information",preview:"Can I get more information?",adId:"123456789",campaignId:"987654321",evidence:"Signed VGraple Click-to-Message lead",leadId:"00000000-0000-4000-8000-000000000004",lastSeenAt:now,version:1},{id:"00000000-0000-4000-8000-000000000002",normalizedPhone:"919000000002",source:"GOOGLE_PROBABLE",intent:"ENQUIRY",resolution:"PENDING",method:"RULE",reason:"Matches configured ad starter",preview:"Found AmplifyWorld through Google",adId:null,campaignId:null,evidence:"Exact Google Ads starter",leadId:null,lastSeenAt:now,version:1},{id:"00000000-0000-4000-8000-000000000003",normalizedPhone:"919000000003",source:"OTHER_UNKNOWN",intent:"NON_LEAD",resolution:"PENDING",method:"RULE",reason:"Recruitment",preview:"Looking for a job vacancy",triageState:"HANDOFF",triageTurns:3,adId:null,campaignId:null,evidence:null,leadId:null,lastSeenAt:now,version:1}];
 await page.route("**/api/v1/**",async route=>{
 const req=route.request(),url=new URL(req.url()),path=url.pathname.slice(7);let data:unknown=[];
 if(path==="/auth/refresh")data={next:"SIGNED_IN",accessToken:"test",user:{id:"user",organizationId:"org",loginId:"test",displayName:"Test Founder",status:"ACTIVE",mustChangePassword:false}};
 else if(path==="/me")data={userId:"user",organizationId:"org",roles:["FOUNDER"],permissions:["leads.read","leads.create"]};
 else if(path==="/notifications")data={items:[],unreadCount:0};
 else if(path==="/notifications/push-key")data={publicKey:null};
 else if(path==="/messages/users")data={items:[]};
 else if(path==="/leads/whatsapp-intake"&&req.method()==="POST") {const body=req.postDataJSON();rows=rows.map(row=>row.id===body.id?{...row,resolution:body.action==="accept"?"ACCEPTED":"DISMISSED",leadId:body.action==="accept"?"00000000-0000-4000-8000-000000000004":null}:row);data={};}
 else if(path==="/leads/whatsapp-intake"){const visible=rows.filter(row=>["PENDING","ACCEPTED"].includes(row.resolution));const items=visible.filter(row=>["source","intent","resolution"].every(k=>!url.searchParams.get(k)||row[k as keyof Row]===url.searchParams.get(k)));data={items,total:items.length,counts:visible.map(row=>({source:row.source,resolution:row.resolution,intent:row.intent,_count:{_all:1}})),automatic:true,aiTriage:true};}
 await route.fulfill({json:{data}});
 });
 await page.setViewportSize({width:1366,height:768});await page.goto("/app/leads/whatsapp");await expect(page.getByRole("heading",{name:"WhatsApp intake"})).toBeVisible();await expect(page.getByText("Meta Ads · verified",{exact:true}).last()).toBeAttached();await expect(page.getByText("Google Ads · probable",{exact:true}).last()).toBeVisible();await expect(page.getByText("Meta auto-import active")).toBeVisible();await expect(page.getByText("AI triage active")).toBeVisible();await expect(page.getByText("Team review",{exact:true})).toBeVisible();await page.screenshot({path:"test-results/whatsapp-intake-desktop.png"});
 await page.setViewportSize({width:390,height:844});await expect(page.getByText("Looking for a job vacancy")).toBeVisible();expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1)).toBeTruthy();await page.screenshot({path:"test-results/whatsapp-intake-mobile.png",fullPage:true});
 await page.getByLabel("Attribution source").selectOption("GOOGLE_PROBABLE");await expect(page.getByText("Found AmplifyWorld through Google")).toBeVisible();await expect(page.getByText("Looking for a job vacancy")).toHaveCount(0);await page.getByRole("button",{name:"Add to CRM"}).click();await expect(page.getByText(/No matching conversations/)).toBeVisible();await page.getByLabel("Intake resolution").selectOption("ACCEPTED");await expect(page.getByRole("link",{name:"Open CRM lead"})).toBeVisible();
 await page.getByLabel("Attribution source").selectOption("");
 await page.getByLabel("Intake resolution").selectOption("PENDING");
 await expect(page.getByText("Looking for a job vacancy")).toBeVisible();
 await page.getByRole("button",{name:"Not a lead"}).click();
 await expect(page.getByText("Looking for a job vacancy")).toHaveCount(0);
 await page.getByLabel("Intake resolution").selectOption("");
 await expect(page.getByText("Looking for a job vacancy")).toHaveCount(0);
 await expect(page.getByLabel("Intake resolution").locator("option[value=DISMISSED]")).toHaveCount(0);
 // Team-initiated conversation is review-only and defaults to Cold Message.
 rows.push({...rows[1],id:"00000000-0000-4000-8000-000000000007",normalizedPhone:"919000000007",source:"OTHER_UNKNOWN",intent:"REVIEW",resolution:"PENDING",reason:"Business-initiated WhatsApp conversation; confirm lead manually",preview:"",evidence:"Outbound WhatsApp message (source unknown)",leadId:null,triageState:"HANDOFF"});
 await page.getByLabel("Intake resolution").selectOption("PENDING");
 await expect(page.getByText("Cold Message · outbound",{exact:true})).toBeVisible();
 await expect(page.getByLabel("CRM source for 919000000007")).toHaveValue("COLD_MESSAGE");
 await page.getByLabel("CRM source for 919000000007").scrollIntoViewIfNeeded();
 await page.screenshot({path:"test-results/whatsapp-outbound-mobile.png"});
 await page.setViewportSize({width:1366,height:768});
 await page.goto("/app/leads/whatsapp");
 await expect(page.getByText("Cold Message · outbound",{exact:true})).toBeVisible();
 await expect(page.getByLabel("CRM source for 919000000007")).toHaveValue("COLD_MESSAGE");
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1)).toBeTruthy();
 await page.screenshot({path:"test-results/whatsapp-outbound-desktop.png"});
 await page.getByRole("button",{name:"Add to CRM"}).click();
 await expect(page.getByText("Cold Message · outbound",{exact:true})).toHaveCount(0);
 // Simulate a new remote conversation then its auto-import; refresh on focus
 // should never leave the accepted card in the Unreviewed filter.
 rows.push({...rows[1],id:"00000000-0000-4000-8000-000000000005",normalizedPhone:"919000000005",source:"OTHER_UNKNOWN",resolution:"PENDING",preview:"New inbound hello",leadId:null});
 await page.getByLabel("Intake resolution").selectOption("PENDING");
 await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
 await expect(page.getByText("New inbound hello")).toBeVisible();
 rows=rows.map(row=>row.id.endsWith("005")?{...row,resolution:"ACCEPTED",leadId:"00000000-0000-4000-8000-000000000006"}:row);
 await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
 await expect(page.getByText("New inbound hello")).toHaveCount(0);

});
