import "dotenv/config";
import assert from "node:assert/strict";
import { createDatabaseClient } from "@digimarket/db";
import type { Principal } from "../auth/service";
import { ClientsService } from "./service";
import { ClientVideoReadinessService,monthWeeks } from "./video-readiness-service";
import { ClientPostReadinessService } from "./post-readiness-service";
import { ClientInfluencerShootService } from "./influencer-shoot-service";
import { LeadsService } from "../leads/service";
import { verifyAgreementExpiry } from "./agreement-expiry.integration";
import { verifyWorkCycles } from "./work-cycle.integration";

if(process.env.NODE_ENV!=="test"||!process.env.DATABASE_URL?.includes("digimarket_ci"))
 throw new Error("Clients integration requires isolated digimarket_ci PostgreSQL");
const db=createDatabaseClient(),clients=new ClientsService(db),leads=new LeadsService(db),videos=new ClientVideoReadinessService(db),posts=new ClientPostReadinessService(db);
const actor=(id:string,org:string,grants:string[]):Principal=>({
 userId:id,organizationId:org,sessionId:"ci",roles:["FOUNDER"],permissions:new Set(grants),
});
const full=["clients.read","clients.create","clients.edit","leads.read","leads.create","leads.edit","leads.convert"];
const fail=(status:number)=>(error:{status?:number})=>error.status===status;
try{
 await verifyAgreementExpiry(db);
 await verifyWorkCycles(db);
 const org=await db.organization.create({data:{name:"Clients Shared CI"}});
 const other=await db.organization.create({data:{name:"Other Clients CI"}});
 const [owner,member,outsider]=await Promise.all([
  db.user.create({data:{organizationId:org.id,loginId:"client-owner",displayName:"Owner",status:"ACTIVE"}}),
  db.user.create({data:{organizationId:org.id,loginId:"client-member",displayName:"Member",status:"ACTIVE"}}),
  db.user.create({data:{organizationId:other.id,loginId:"client-outside",displayName:"Outside",status:"ACTIVE"}}),
 ]);
 const manager=actor(owner.id,org.id,full),team=actor(member.id,org.id,["clients.read","clients.edit","leads.read","leads.edit.own","leads.convert"]),external=actor(outsider.id,other.id,full);
 await assert.rejects(()=>clients.create(manager,{businessName:"Manual client"}),fail(405));
 const created=await leads.create(manager,{phone:"919876543210"});
 assert.equal((await clients.list(manager,{limit:30})).items.length,0);
 const approved=await leads.update(team,created.id,{version:created.version,status:"APPROVED",
  businessName:"Agency Cafe",contactName:"Owner",businessType:"Cafe",stageNote:"Meeting successful"});
 assert.equal(approved.status,"APPROVED");
 const client=await db.client.findUniqueOrThrow({where:{sourceLeadId:created.id}});
 assert.equal(client.businessName,"Agency Cafe");
 assert.equal(client.phone,"919876543210");
 assert.equal((await clients.detail(team,client.id)).contacts.length,1);
 assert.equal((await clients.list(team,{limit:30})).items.length,1);
 assert.equal((await clients.list(external,{limit:30})).items.length,0);
 await assert.rejects(()=>clients.convert(manager,created.id,approved.version),fail(405));
 await assert.rejects(()=>clients.update(external,client.id,{version:1,businessName:"Wrong tenant"}),fail(404));
 await assert.rejects(()=>clients.detail(external,client.id),fail(404));
 // Weekly client video readiness: ready stock is produced once and delivered
 // once, with carry-over between months and no future negative stock.
 assert.equal(monthWeeks("2026-02").length,4);
 assert.equal(monthWeeks("2028-02").length,5);
 const emptyVideos=await videos.monthly(manager,client.id,"2026-11");
 assert.equal(emptyVideos.remainingStock,0);
 assert.equal(emptyVideos.weeks.length,5);
 const ready=await videos.saveWeek(manager,client.id,"2026-11",1,
  {readyAdded:6,delivered:0,note:"Six edited reels in stock",version:0});
 assert.equal(ready.version,1);
 await assert.rejects(()=>videos.saveWeek(manager,client.id,"2026-11",1,
  {readyAdded:7,delivered:0,version:0}),fail(409));
 await videos.saveWeek(team,client.id,"2026-11",2,
  {readyAdded:0,delivered:3,note:"Three client deliveries",version:0});
 let stock=await videos.monthly(manager,client.id,"2026-11");
 assert.equal(stock.readyThisMonth,6);
 assert.equal(stock.deliveredThisMonth,3);
 assert.equal(stock.remainingStock,3);
 assert.equal(stock.weeks[0].remainingStock,6);
 assert.equal(stock.weeks[1].availableBefore,6);
 assert.equal(stock.weeks[1].remainingStock,3);
 const dec=await videos.monthly(manager,client.id,"2026-12");
 assert.equal(dec.openingStock,3);
 assert.equal(dec.remainingStock,3);
 await videos.saveWeek(team,client.id,"2026-12",1,
  {readyAdded:2,delivered:4,note:"Four delivered in December",version:0});
 stock=await videos.monthly(manager,client.id,"2026-12");
 assert.equal(stock.openingStock,3);
 assert.equal(stock.remainingStock,1);
 await assert.rejects(()=>videos.saveWeek(manager,client.id,"2026-11",1,
  {readyAdded:4,delivered:0,note:"Backdated shortage",version:1}),fail(422));
 await assert.rejects(()=>videos.saveWeek(manager,client.id,"2026-11",2,
  {readyAdded:0,delivered:8,version:1}),fail(422));
 await assert.rejects(()=>videos.saveWeek(manager,client.id,"2026-02",5,
  {readyAdded:1,delivered:0,version:0}),fail(422));
 const corrected=await videos.saveWeek(manager,client.id,"2026-11",1,
  {readyAdded:7,delivered:0,note:"Corrected stock",version:1});
 assert.equal(corrected.version,2);
 assert.equal((await videos.monthly(team,client.id,"2026-12")).remainingStock,2);
 const viewer=actor(member.id,org.id,["clients.read"]);
 await assert.rejects(()=>videos.saveWeek(viewer,client.id,"2026-11",3,
  {readyAdded:1,delivered:0,version:0}),fail(403));
 await assert.rejects(()=>videos.monthly(external,client.id,"2026-11"),fail(404));
 await assert.rejects(()=>videos.saveWeek(external,client.id,"2026-11",3,
  {readyAdded:10,delivered:0,version:0}),fail(404));
 assert.ok((await db.auditLog.count({where:{organizationId:org.id,
  action:"clients.video_readiness_saved",entityId:client.id}}))>=4);
 
 // Post readiness is an independent stock ledger. Post edits never change videos.
 const initialPosts=await posts.monthly(manager,client.id,"2026-11");
 assert.equal(initialPosts.remainingStock,0);
 assert.equal(initialPosts.weeks.length,5);
 const firstPost=await posts.saveWeek(manager,client.id,"2026-11",1,
  {readyAdded:10,delivered:0,note:"Ten completed graphics",version:0});
 assert.equal(firstPost.version,1);
 await posts.saveWeek(team,client.id,"2026-11",2,
  {readyAdded:2,delivered:6,note:"Six posts delivered",version:0});
 const novPosts=await posts.monthly(manager,client.id,"2026-11");
 assert.equal(novPosts.readyThisMonth,12);
 assert.equal(novPosts.deliveredThisMonth,6);
 assert.equal(novPosts.remainingStock,6);
 assert.equal(novPosts.weeks[1].availableBefore,10);
 assert.equal((await posts.monthly(manager,client.id,"2026-12")).openingStock,6);
 await posts.saveWeek(team,client.id,"2026-12",1,
  {readyAdded:1,delivered:4,note:"Four December deliveries",version:0});
 assert.equal((await posts.monthly(manager,client.id,"2026-12")).remainingStock,3);
 await assert.rejects(()=>posts.saveWeek(manager,client.id,"2026-11",1,
  {readyAdded:11,delivered:0,version:0}),fail(409));
 await assert.rejects(()=>posts.saveWeek(manager,client.id,"2026-11",1,
  {readyAdded:5,delivered:0,version:1}),fail(422));
 await assert.rejects(()=>posts.saveWeek(manager,client.id,"2026-11",2,
  {readyAdded:0,delivered:15,version:1}),fail(422));
 await assert.rejects(()=>posts.saveWeek(manager,client.id,"2026-02",5,
  {readyAdded:1,delivered:0,version:0}),fail(422));
 const postUpdated=await posts.saveWeek(manager,client.id,"2026-11",1,
  {readyAdded:11,delivered:0,note:"Updated stock",version:1});
 assert.equal(postUpdated.version,2);
 assert.equal((await posts.monthly(team,client.id,"2026-12")).remainingStock,4);
 assert.equal((await videos.monthly(team,client.id,"2026-12")).remainingStock,2);
 await assert.rejects(()=>posts.saveWeek(viewer,client.id,"2026-11",3,
  {readyAdded:1,delivered:0,version:0}),fail(403));
 await assert.rejects(()=>posts.monthly(external,client.id,"2026-11"),fail(404));
 await assert.rejects(()=>posts.saveWeek(external,client.id,"2026-11",3,
  {readyAdded:2,delivered:0,version:0}),fail(404));
 assert.ok((await db.auditLog.count({where:{organizationId:org.id,
  action:"clients.post_readiness_saved",entityId:client.id}}))>=4);

 // Festival posts are counted separately and must never consume regular stock.
 const festivalWeek=await posts.saveWeek(manager,client.id,"2026-11",3,{
  readyAdded:0,delivered:0,festivalReadyAdded:3,festivalDelivered:1,
  festivalNote:"Chhath creative",version:0
 });
 assert.equal(festivalWeek.festivalReadyAdded,3);
 await posts.saveWeek(team,client.id,"2026-11",4,{
  readyAdded:0,delivered:0,festivalReadyAdded:0,festivalDelivered:1,
  festivalNote:"Festival post published",version:0
 });
 let festivalMonth=await posts.monthly(manager,client.id,"2026-11");
 assert.equal(festivalMonth.festivalReadyThisMonth,3);
 assert.equal(festivalMonth.festivalDeliveredThisMonth,2);
 assert.equal(festivalMonth.festivalRemainingStock,1);
 assert.equal(festivalMonth.remainingStock,7);
 assert.equal(festivalMonth.weeks[2].festivalAvailableBefore,0);
 assert.equal(festivalMonth.weeks[2].festivalRemainingStock,2);
 assert.equal((await posts.monthly(manager,client.id,"2026-12")).festivalOpeningStock,1);
 // December already has a regular post movement at version 1.
 await posts.saveWeek(manager,client.id,"2026-12",1,{
  readyAdded:1,delivered:4,festivalReadyAdded:0,festivalDelivered:1,version:1
 });
 const decemberPosts=await posts.monthly(manager,client.id,"2026-12");
 assert.equal(decemberPosts.festivalRemainingStock,0);
 assert.equal(decemberPosts.remainingStock,4);
 await assert.rejects(()=>posts.saveWeek(manager,client.id,"2026-11",3,{
  readyAdded:0,delivered:0,festivalReadyAdded:1,festivalDelivered:1,version:1
 }),fail(422));
 await assert.rejects(()=>posts.saveWeek(manager,client.id,"2026-11",4,{
  readyAdded:0,delivered:0,festivalReadyAdded:0,festivalDelivered:10,version:1
 }),fail(422));
 // Older apps that omit festival fields must preserve the existing inventory.
 await posts.saveWeek(manager,client.id,"2026-11",3,{
  readyAdded:0,delivered:0,note:"Legacy regular post update",version:1
 });
 festivalMonth=await posts.monthly(manager,client.id,"2026-11");
 assert.equal(festivalMonth.festivalRemainingStock,1);
 assert.equal(festivalMonth.weeks[2].festivalNote,"Chhath creative");
 assert.equal((await posts.monthly(manager,client.id,"2026-12")).festivalRemainingStock,0);


 const updated=await clients.update(team,client.id,{version:1,businessName:"Agency Cafe Updated",businessType:"Hospitality"});
 assert.equal(updated.version,2);
 assert.equal(updated.businessType,"Hospitality");
 await assert.rejects(()=>clients.update(team,client.id,{version:2,monthlyFee:"15000"}),fail(403));
 const financeEditor={...team,permissions:new Set([...team.permissions,"finance.read.all"])};
 const agreement=await clients.update(financeEditor,client.id,{
   version:2,contractStartOn:"2026-10-29",contractEndOn:"2026-11-28",
   monthlyFee:"15000.00",monthlyAdBudget:"3000.00",
 });
 assert.equal(agreement.monthlyFee?.toFixed(4),"15000.0000");
 assert.equal(agreement.contractEndOn?.toISOString().slice(0,10),"2026-11-28");
  // Both trackers must share the same dates and reject weeks outside contract.
  const firstContractVideo=await videos.monthly(manager,client.id,"2026-10");
  assert.deepEqual(firstContractVideo.weeks.map(w=>[w.from,w.to]),[["2026-10-29","2026-11-04"]]);
  const contractPosts=await posts.monthly(manager,client.id,"2026-11");
  assert.deepEqual(contractPosts.weeks.map(w=>[w.from,w.to]),[
   ["2026-11-05","2026-11-11"],["2026-11-12","2026-11-18"],
   ["2026-11-19","2026-11-25"],["2026-11-26","2026-11-28"]
  ]);
  assert.equal((await videos.monthly(manager,client.id,"2026-12")).weeks.length,0);
  assert.equal((await posts.monthly(manager,client.id,"2026-12")).weeks.length,0);
  await assert.rejects(()=>videos.saveWeek(manager,client.id,"2026-12",2,
   {readyAdded:1,delivered:0,version:0}),fail(422));
  await assert.rejects(()=>posts.saveWeek(manager,client.id,"2026-12",2,
   {readyAdded:1,delivered:0,version:0}),fail(422));
 await assert.rejects(()=>clients.update(team,client.id,{version:agreement.version,
   contractStartOn:"2026-12-01",contractEndOn:"2026-11-01"}),fail(422));
 await assert.rejects(()=>clients.update(team,client.id,{version:agreement.version,
   contractEndOn:"2026-10-01"}),fail(422));
 await assert.rejects(()=>clients.update(manager,client.id,{version:1,status:"PAUSED"}),fail(409));
 const contact=await clients.addContact(team,client.id,{name:"Manager",role:"Marketing",isPrimary:true});
 assert.ok(contact.id);
 assert.equal((await clients.detail(team,client.id)).contacts.filter(c=>c.isPrimary).length,1);
 assert.equal(Object.prototype.hasOwnProperty.call(await clients.detail(team,client.id),"services"),false);
 assert.equal((await db.client.count({where:{id:client.id}})),1);
 assert.equal((await clients.list(manager,{limit:30,q:"Updated"})).items.length,1);
 assert.e…44264 tokens truncated…        DateTime? @db.Timestamptz(6)
  lastUsedAt       DateTime? @db.Timestamptz(6)
  createdAt        DateTime  @default(now()) @db.Timestamptz(6)
  deviceLabel      String?   @db.VarChar(160)
  user             User      @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([userId, expiresAt])
}

model Team {
  id             String        @id @default(uuid()) @db.Uuid
  organizationId String        @db.Uuid
  name           String        @db.VarChar(160)
  createdAt      DateTime      @default(now()) @db.Timestamptz(6)
  organization   Organization  @relation(fields: [organizationId], references: [id], onDelete: Restrict)
  members        TeamMember[]

  @@unique([organizationId, name])
}

model TeamMember {
  teamId String @db.Uuid
  userId String @db.Uuid
  team   Team   @relation(fields: [teamId], references: [id], onDelete: Cascade)
  user   User   @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@id([teamId, userId])
  @@index([userId])
}

model FounderProfile {
  id               String        @id @default(uuid()) @db.Uuid
  organizationId   String        @db.Uuid
  userId           String?       @unique @db.Uuid
  displayName      String        @db.VarChar(160)
  title            String        @db.VarChar(160)
  responsibilities String        @db.Text
  sortOrder        Int           @default(0)
  version          Int           @default(1)
  isActive         Boolean       @default(true)
  createdAt        DateTime      @default(now()) @db.Timestamptz(6)
  updatedAt        DateTime      @updatedAt @db.Timestamptz(6)
  organization     Organization  @relation(fields: [organizationId], references: [id], onDelete: Restrict)
  user             User?         @relation(fields: [userId], references: [id], onDelete: SetNull)

  @@index([organizationId, sortOrder])
}

model AuditLog {
  id             String       @id @default(uuid()) @db.Uuid
  organizationId String       @db.Uuid
  actorId        String?      @db.Uuid
  action         String       @db.VarChar(120)
  entityType     String       @db.VarChar(120)
  entityId       String       @db.VarChar(160)
  requestId      String?      @db.VarChar(160)
  beforeRedacted Json?
  afterRedacted  Json?
  createdAt      DateTime     @default(now()) @db.Timestamptz(6)
  organization   Organization @relation(fields: [organizationId], references: [id], onDelete: Restrict)
  actor          User?        @relation("AuditActor", fields: [actorId], references: [id], onDelete: SetNull)

  @@index([organizationId, createdAt])
  @@index([organizationId, entityType, entityId])
}

model OutboxEvent {
  id             String       @id @default(uuid()) @db.Uuid
  organizationId String       @db.Uuid
  eventKey       String?      @db.VarChar(160)
  kind           String       @db.VarChar(120)
  aggregateType  String       @db.VarChar(120)
  aggregateId    String       @db.VarChar(160)
  payloadMinimal Json
  status         OutboxStatus @default(PENDING)
  attempts       Int          @default(0)
  availableAt    DateTime     @default(now()) @db.Timestamptz(6)
  publishedAt    DateTime?    @db.Timestamptz(6)
  createdAt      DateTime     @default(now()) @db.Timestamptz(6)
  organization   Organization @relation(fields: [organizationId], references: [id], onDelete: Restrict)

  @@unique([organizationId, eventKey])
  @@index([status, availableAt])
  @@index([organizationId, createdAt])
}

model ApprovalPolicy {
  id               String           @id @default(uuid()) @db.Uuid
  organizationId   String           @db.Uuid
  category         ApprovalCategory
  name             String           @db.VarChar(160)
  approverRoleKeys String[]         @default([])
  active           Boolean          @default(true)
  createdAt        DateTime         @default(now()) @db.Timestamptz(6)
  updatedAt        DateTime         @updatedAt @db.Timestamptz(6)
  organization     Organization     @relation(fields: [organizationId], references: [id], onDelete: Restrict)
  requests         ApprovalRequest[]
  @@unique([organizationId, category])
  @@index([organizationId, active])
}

model ApprovalRequest {
  id               String           @id @default(uuid()) @db.Uuid
  organizationId   String           @db.Uuid
  policyId         String           @db.Uuid
  requesterId      String           @db.Uuid
  title            String           @db.VarChar(180)
  description      String           @db.Text
  referenceType    String?          @db.VarChar(80)
  referenceId      String?          @db.VarChar(160)
  status           ApprovalStatus   @default(PENDING)
  approverRoleKeys String[]         @default([])
  createdAt        DateTime         @default(now()) @db.Timestamptz(6)
  decidedAt        DateTime?        @db.Timestamptz(6)
  organization     Organization     @relation(fields: [organizationId], references: [id], onDelete: Restrict)
  policy           ApprovalPolicy   @relation(fields: [policyId], references: [id], onDelete: Restrict)
  requester        User             @relation("ApprovalRequester", fields: [requesterId], references: [id], onDelete: Restrict)
  decision         ApprovalDecision?
  financeEntry     FinancialTransaction?
  projectDeliverable ProjectDeliverable? @relation("DeliverableCurrentApproval")
  contentPost ContentPost? @relation("ContentCurrentApproval")
  @@index([organizationId, status, createdAt])
  @@index([organizationId, requesterId, createdAt])
}

model ApprovalDecision {
  id        String          @id @default(uuid()) @db.Uuid
  requestId String          @unique @db.Uuid
  actorId   String          @db.Uuid
  outcome   ApprovalOutcome
  reason    String?         @db.VarChar(1000)
  createdAt DateTime        @default(now()) @db.Timestamptz(6)
  request   ApprovalRequest @relation(fields: [requestId], references: [id], onDelete: Restrict)
  actor     User            @relation("ApprovalActor", fields: [actorId], references: [id], onDelete: Restrict)
  @@index([actorId, createdAt])
}

model FinancialCategory {
  purpose FinancialCategoryPurpose @default(GENERAL)
  id             String @id @default(uuid()) @db.Uuid
  organizationId String @db.Uuid
  kind           FinanceKind
  name           String @db.VarChar(120)
  normalizedName String @db.VarChar(120)
  active         Boolean @default(true)
  createdAt      DateTime @default(now()) @db.Timestamptz(6)
  updatedAt      DateTime @updatedAt @db.Timestamptz(6)
  organization   Organization @relation(fields: [organizationId], references: [id], onDelete: Restrict)
  entries        FinancialTransaction[]
  paymentEntries Payment[]
  @@unique([organizationId, kind, normalizedName])
  @@index([organizationId, kind, active])
}

model FinancialTransaction {
  moneyAccountId String? @db.Uuid
  moneyAccount MoneyAccount? @relation(fields:[moneyAccountId],references:[id],onDelete:Restrict)
  reversesId String? @unique @db.Uuid
  reverses FinancialTransaction? @relation("FinanceReversal",fields:[reversesId],references:[id],onDelete:Restrict)
  reversedBy FinancialTransaction? @relation("FinanceReversal")
  id                String @id @default(uuid()) @db.Uuid
  organizationId    String @db.Uuid
  enteredById       String @db.Uuid
  categoryId        String @db.Uuid
  approvalRequestId String @unique @db.Uuid
  receiptAssetId String? @db.Uuid
  receiptAsset Asset? @relation("FinanceReceipt",fields:[receiptAssetId],references:[id],onDelete:Restrict)
  // Non-null only for client-funded Meta Ads; excluded from the agency expense ledger.
  clientId String? @db.Uuid
  client Client? @relation("ClientMetaAdSpend", fields:[clientId], references:[id], onDelete:Restrict)
  idempotencyKey    String @db.Uuid
  kind              FinanceKind
  amount            Decimal @db.Decimal(19,4)
  currencyCode      String @db.VarChar(3)
  occurredOn        DateTime @db.Date
  merchantOrSource  String? @db.VarChar(160)
  method            FinanceMethod
  description       String? @db.VarChar(2000)
  status            FinanceStatus @default(PENDING)
  postedAt          DateTime? @db.Timestamptz(6)
  createdAt         DateTime @default(now()) @db.Timestamptz(6)
  organization      Organization @relation(fields: [organizationId], references: [id], onDelete: Restrict)
  enteredBy         User @relation("FinancialSubmitter", fields: [enteredById], references: [id], onDelete: Restrict)
  category          FinancialCategory @relation(fields: [categoryId], references: [id], onDelete: Restrict)
  approvalRequest   ApprovalRequest @relation(fields: [approvalRequestId], references: [id], onDelete: Restrict)
  verifiedPayment   Payment? @relation("PaymentLedgerEntry")
  costAllocationVersion Int @default(0)
  costAllocations CostAllocation[]
  @@unique([organizationId, idempotencyKey])
  @@index([organizationId,receiptAssetId])
  @@index([organizationId,clientId,occurredOn])
  @@index([organizationId, status, kind, occurredOn])
  @@index([organizationId, enteredById, createdAt])
}

model Lead {
  id                String      @id @default(uuid()) @db.Uuid
  organizationId    String      @db.Uuid
  businessName      String      @db.VarChar(180)
  normalizedBusinessName String @db.VarChar(180)
  contactName       String?     @db.VarChar(160)
  phone             String?     @db.VarChar(40)
  normalizedPhone   String?     @db.VarChar(20)
  businessType      String?     @db.VarChar(120)
  location          String?     @db.VarChar(240)
  googleMapsUrl     String?     @db.VarChar(1000)
  websiteUrl        String?     @db.VarChar(500)
  instagramUrl      String?     @db.VarChar(500)
  source            String?     @db.VarChar(120)
  stageNote         String      @default("") @db.Text
  status            LeadStage   @default(PENDING)
  temperature       LeadTemperature @default(UNCLASSIFIED)
  assignedToId      String?     @db.Uuid
  createdById       String      @db.Uuid
  nextFollowUpAt    DateTime?   @db.Timestamptz(6)
  meetingAt         DateTime?   @db.Timestamptz(6)
  meetingType       String      @default("UNSPECIFIED") @db.VarChar(24)
  meetingJoinUrl    String?     @db.VarChar(1000)
  meetingDurationMinutes Int    @default(60)
  importKey         String?     @db.Uuid
  deletedAt         DateTime?   @db.Timestamptz(6)
  deletedById       String?     @db.Uuid
  version           Int         @default(1)
  createdAt         DateTime    @default(now()) @db.Timestamptz(6)
  updatedAt         DateTime    @updatedAt @db.Timestamptz(6)
  organization      Organization @relation(fields: [organizationId], references: [id], onDelete: Restrict)
  creator           User        @relation("LeadCreator", fields: [createdById], references: [id], onDelete: Restrict)
  assignee          User?       @relation("LeadAssignee", fields: [assignedToId], references: [id], onDelete: Restrict)
  activities        LeadActivity[]
  duplicateMatches  LeadDuplicateCandidate[] @relation("LeadDuplicateSource")
  duplicateCandidates LeadDuplicateCandidate[] @relation("LeadDuplicateMatch")
  convertedClient Client? @relation("ClientSourceLead")
  @@unique([organizationId, importKey])
  @@index([organizationId, status, updatedAt])
  @@index([organizationId, deletedAt, createdAt])
  @@index([organizationId, assignedToId, nextFollowUpAt])
  @@index([organizationId, status, meetingAt])
  @@index([organizationId, normalizedPhone])
  @@index([organizationId, normalizedBusinessName])
}

model LeadActivity {
  id        String  @id @default(uuid()) @db.Uuid
  leadId    String  @db.Uuid
  actorId   String  @db.Uuid
  kind      LeadActivityKind
  note      String? @db.VarChar(2000)
  metadata  Json?
  createdAt DateTime @default(now()) @db.Timestamptz(6)
  lead      Lead @relation(fields: [leadId], references: [id], onDelete: Restrict)
  actor     User @relation("LeadActivityActor", fields: [actorId], references: [id], onDelete: Restrict)
  @@index([leadId, createdAt])
}

model LeadDuplicateCandidate {
  id            String @id @default(uuid()) @db.Uuid
  organizationId String @db.Uuid
  leadId        String @db.Uuid
  candidateId   String @db.Uuid
  reason        String @db.VarChar(80)
  resolution    LeadDuplicateResolution @default(OPEN)
  resolvedById  String? @db.Uuid
  resolvedAt    DateTime? @db.Timestamptz(6)
  createdAt     DateTime @default(now()) @db.Timestamptz(6)
  organization  Organization @relation(fields: [organizationId], references: [id], onDelete: Restrict)
  lead          Lead @relation("LeadDuplicateSource", fields: [leadId], references: [id], onDelete: Restrict)
  candidate     Lead @relation("LeadDuplicateMatch", fields: [candidateId], references: [id], onDelete: Restrict)
  reviewer      User? @relation("LeadDuplicateReviewer", fields: [resolvedById], references: [id], onDelete: Restrict)
  @@unique([organizationId, leadId, candidateId])
  @@index([organizationId, resolution, createdAt])
}

model Client {
  fundEntries ClientFundEntry[]
  id String @id @default(uuid()) @db.Uuid
  organizationId String @db.Uuid
  sourceLeadId String? @unique @db.Uuid
  managerId String? @db.Uuid
  health String @default("UNASSESSED") @db.VarChar(24)
  onboarding String[] @default([])
  currentAgreementStartOn DateTime? @db.Date
  createdById String @db.Uuid
  businessName String @db.VarChar(180)
  businessType String? @db.VarChar(120)
  phone String? @db.VarChar(40)
  email String? @db.VarChar(255)
  location String? @db.VarChar(240)
  websiteUrl String? @db.VarChar(500)
  instagramUrl String? @db.VarChar(500)
  facebookUrl String? @db.VarChar(500)
  notes String? @db.VarChar(2000)
  contractStartOn DateTime? @db.Date
  contractEndOn DateTime? @db.Date
  agreementEndedOn DateTime? @db.Date
  agreementEndReason String? @db.VarChar(500)
  monthlyFee Decimal? @db.Decimal(19,4)
  profitSharePercent Decimal? @db.Decimal(7,4)
  monthlyAdBudget Decimal? @db.Decimal(19,4)
  status ClientStatus @default(ACTIVE)
  version Int @default(1)
  createdAt DateTime @default(now()) @db.Timestamptz(6)
  updatedAt DateTime @updatedAt @db.Timestamptz(6)
  organization Organization @relation(fields: [organizationId], references: [id], onDelete: Restrict)
  creator User @relation("ClientCreator", fields: [createdById], references: [id], onDelete: Restrict)
  manager User? @relation("ClientManager", fields:[managerId], references:[id], onDelete:SetNull)
  sourceLead Lead? @relation("ClientSourceLead", fields: [sourceLeadId], references: [id], onDelete: Restrict)
  contacts ClientContact[]
  services ClientService[]
  assets Asset[]
  assetUploadIntents AssetUploadIntent[]
  projects Project[]
  contentPosts ContentPost[]
  invoices Invoice[]
  payments Payment[]
  billingSchedules BillingSchedule[]
  costAllocations CostAllocation[]
  metaAdSpend FinancialTransaction[] @relation("ClientMetaAdSpend")
  reviewCards ReviewCard[]
  workCycles ClientWorkCycle[]
  videoWeeks ClientVideoWeek[]
  postWeeks ClientPostWeek[]
  influencerCycles ClientInfluencerCycle[]
  revenueRecognitions RevenueRecognition[]
  @@index([organizationId,status,updatedAt])
  @@index([organizationId,businessName])
  @@index([organizationId, status, contractEndOn])
}

model ClientContact {
  id String @id @default(uuid()) @db.Uuid
  clientId String @db.Uuid
  name String @db.VarChar(160)
  role String? @db.VarChar(120)
  phone String? @db.VarChar(40)
  email String? @db.VarChar(255)
  isPrimary Boolean @default(false)
  createdAt DateTime @default(now()) @db.Timestamptz(6)
  client Client @relation(fields: [clientId], references: [id], onDelete: Restrict)
  @@index([clientId,createdAt])
}

model ClientService {
  id String @id @default(uuid()) @db.Uuid
  clientId String @db.Uuid
  name String @db.VarChar(120)
  description String? @db.VarChar(1000)
  monthlyTarget Int?
  status ClientServiceStatus @default(ACTIVE)
  createdAt DateTime @default(now()) @db.Timestamptz(6)
  updatedAt DateTime @updatedAt @db.Timestamptz(6)
  client Client @relation(fields: [clientId], references: [id], onDelete: Restrict)
  tasks Task[]
  recurrences TaskRecurrence[]
  @@index([clientId,status])
}

model AssetUploadIntent {
  id String @id @default(uuid()) @db.Uuid
  organizationId String @db.Uuid
  createdById String @db.Uuid
  clientId String? @db.Uuid
  publicId String @unique @db.VarChar(255)
  filename String @db.VarChar(180)
  contentType String @db.VarChar(100)
  resourceType AssetResourceType
  expectedBytes Int
  status AssetUploadState @default(PENDING)
  expiresAt DateTime @db.Timestamptz(6)
  createdAt DateTime @default(now()) @db.Timestamptz(6)
  organization Organization @relation(fields: [organizationId], references: [id], onDelete: Restrict)
  creator User @relation("AssetIntentCreator", fields: [createdById], references: [id], onDelete: Restrict)
  client Client? @relation(fields: [clientId], references: [id], onDelete: Restrict)
  asset Asset?
  @@index([organizationId,expiresAt,status])
}

model AssetFolder {
  id String @id @default(uuid()) @db.Uuid
  organizationId String @db.Uuid
  createdById String @db.Uuid
  parentId String? @db.Uuid
  name String @db.VarChar(120)
  color String @default("#A56CE4") @db.VarChar(7)
  version Int @default(1)
  createdAt DateTime @default(now()) @db.Timestamptz(6)
  updatedAt DateTime @updatedAt @db.Timestamptz(6)
  organization Organization @relation(fields:[organizationId],references:[id],onDelete:Restrict)
  parent AssetFolder? @relation("FolderTree",fields:[parentId],references:[id],onDelete:Restrict)
  children AssetFolder[] @relation("FolderTree")
  assets Asset[]
  @@index([organizationId,parentId,name])
}

model Asset {
  folderId String? @db.Uuid
  folder AssetFolder? @relation(fields:[folderId],references:[id],onDelete:SetNull)
  id String @id @default(uuid()) @db.Uuid
  organizationId String @db.Uuid
  uploadedById String @db.Uuid
  clientId String? @db.Uuid
  uploadIntentId String @unique @db.Uuid
  providerAssetId String @unique @db.VarChar(120)
  publicId String @unique @db.VarChar(255)
  filename String @db.VarChar(180)
  contentType String @db.VarChar(100)
  resourceType AssetResourceType
  format String @db.VarChar(16)
  bytes Int
  status AssetStatus @default(ACTIVE)
  version Int @default(1)
  createdAt DateTime @default(now()) @db.Timestamptz(6)
  updatedAt DateTime @updatedAt @db.Timestamptz(6)
  organization Organization @relation(fields: [organizationId], references: [id], onDelete: Restrict)
  uploader User @relation("AssetCreator", fields: [uploadedById], references: [id], onDelete: Restrict)
  client Client? @relation(fields: [clientId], references: [id], onDelete: Restrict)
  uploadIntent AssetUploadIntent @relation(fields: [uploadIntentId], references: [id], onDelete: Restrict)
  projectDeliverables ProjectDeliverable[]
  contentPostAssets ContentPostAsset[]
  financeReceipts FinancialTransaction[] @relation("FinanceReceipt")
  @@index([organizationId,status,createdAt])
  @@index([organizationId,folderId,status,createdAt])
  @@index([organizationId,clientId,createdAt])
  @@index([organizationId,filename])
}

 
// Module 10: client-linked delivery management with membership-scoped reads.
model Project {
  id String @id @default(uuid()) @db.Uuid
  organizationId String @db.Uuid
  clientId String @db.Uuid
  createdById String @db.Uuid
  name String @db.VarChar(180)
  description String? @db.VarChar(2000)
  status ProjectStatus @default(PLANNED)
  startOn DateTime? @db.Date
  dueOn DateTime? @db.Date
  version Int @default(1)
  createdAt DateTime @default(now()) @db.Timestamptz(6)
  updatedAt DateTime @updatedAt @db.Timestamptz(6)
  organization Organization @relation(fields:[organizationId], references:[id], onDelete:Restrict)
  client Client @relation(fields:[clientId], references:[id], onDelete:Restrict)
  creator User @relation("ProjectCreator", fields:[createdById], references:[id], onDelete:Restrict)
  members ProjectMember[]
  milestones ProjectMilestone[]
  deliverables ProjectDeliverable[]
  tasks Task[]
  taskRecurrences TaskRecurrence[]
  contentPosts ContentPost[]
  costAllocations CostAllocation[]
  @@index([organizationId,status,updatedAt])
  @@index([organizationId,clientId,createdAt])
}

model ProjectMember {
  projectId String @db.Uuid
  userId String @db.Uuid
  role ProjectMemberRole @default(CONTRIBUTOR)
  createdAt DateTime @default(now()) @db.Timestamptz(6)
  project Project @relation(fields:[projectId], references:[id], onDelete:Restrict)
  user User @relation(fields:[userId], references:[id], onDelete:Restrict)
  @@id([projectId,userId])
  @@index([userId])
}

model ProjectMilestone {
  id String @id @default(uuid()) @db.Uuid
  projectId String @db.Uuid
  title String @db.VarChar(180)
  dueOn DateTime? @db.Date
  status MilestoneStatus @default(OPEN)
  version Int @default(1)
  createdAt DateTime @default(now()) @db.Timestamptz(6)
  updatedAt DateTime @updatedAt @db.Timestamptz(6)
  project Project @relation(fields:[projectId], references:[id], onDelete:Restrict)
  deliverables ProjectDeliverable[]
  @@index([projectId,status,dueOn])
}

model ProjectDeliverable {
  id String @id @default(uuid()) @db.Uuid
  projectId String @db.Uuid
  milestoneId String? @db.Uuid
  assetId String? @db.Uuid
  approvalRequestId String? @unique @db.Uuid
  title String @db.VarChar(180)
  description String? @db.VarChar(2000)
  status DeliverableStatus @default(DRAFT)
  version Int @default(1)
  revision Int @default(1)
  createdAt DateTime @default(now()) @db.Timestamptz(6)
  updatedAt DateTime @updatedAt @db.Timestamptz(6)
  project Project @relation(fields:[projectId], references:[id], onDelete:Restrict)
  milestone ProjectMilestone? @relation(fields:[milestoneId], references:[id], onDelete:Restrict)
  asset Asset? @relation(fields:[assetId], references:[id], onDelete:Restrict)
  approvalRequest ApprovalRequest? @relation("DeliverableCurrentApproval", fields:[approvalRequestId], references:[id], onDelete:Restrict)
  @@index([projectId,status,updatedAt])
  @@index([milestoneId])
  @@index([assetId])
}


// Module 11: assignable tasks, checklists, comments and durable recurrence cursor.
// BullMQ is a wakeup mechanism only; the database constraints provide exactly-once occurrence creation.
model Task {
  id String @id @default(uuid()) @db.Uuid
  organizationId String @db.Uuid
  projectId String? @db.Uuid
  createdById String @db.Uuid
  recurrenceId String? @db.Uuid
  serviceId String? @db.Uuid
  scheduledFor DateTime? @db.Timestamptz(6)
  title String @db.VarChar(180)
  description String? @db.VarChar(2000)
  priority TaskPriority @default(MEDIUM)
  status TaskStatus @default(TODO)
  dueAt DateTime? @db.Timestamptz(6)
  completedAt DateTime? @db.Timestamptz(6)
  version Int @default(1)
  createdAt DateTime @default(now()) @db.Timestamptz(6)
  updatedAt DateTime @updatedAt @db.Timestamptz(6)
  organization Organization @relation(fields:[organizationId],references:[id],onDelete:Restrict)
  project Project? @relation(fields:[projectId],references:[id],onDelete:Restrict)
  creator User @relation("TaskCreator",fields:[createdById],references:[id],onDelete:Restrict)
  recurrence TaskRecurrence? @relation(fields:[recurrenceId],references:[id],onDelete:Restrict)
  service ClientService? @relation(fields:[serviceId],references:[id],onDelete:Restrict)
  assignees TaskAssignment[]
  checklist TaskChecklistItem[]
  comments TaskComment[]
  @@unique([recurrenceId,scheduledFor])
  @@index([organizationId,status,dueAt])
  @@index([organizationId,createdAt,id])
  @@index([projectId,status])
  @@index([serviceId,status])
}

model TaskAssignment {
  taskId String @db.Uuid
  userId String @db.Uuid
  createdAt DateTime @default(now()) @db.Timestamptz(6)
  task Task @relation(fields:[taskId],references:[id],onDelete:Cascade)
  user User @relation(fields:[userId],references:[id],onDelete:Restrict)
  @@id([taskId,userId])
  @@index([userId,taskId])
}

model TaskChecklistItem {
  id String @id @default(uuid()) @db.Uuid
  taskId String @db.Uuid
  label String @db.VarChar(240)
  completed Boolean @default(false)
  createdAt DateTime @default(now()) @db.Timestamptz(6)
  updatedAt DateTime @updatedAt @db.Timestamptz(6)
  task Task @relation(fields:[taskId],references:[id],onDelete:Cascade)
  @@index([taskId,createdAt])
}

model TaskComment {
  id String @id @default(uuid()) @db.Uuid
  taskId String @db.Uuid
  authorId String @db.Uuid
  body String @db.VarChar(2000)
  createdAt DateTime @default(now()) @db.Timestamptz(6)
  task Task @relation(fields:[taskId],references:[id],onDelete:Cascade)
  author User @relation(fields:[authorId],references:[id],onDelete:Restrict)
  @@index([taskId,createdAt])
}

model TaskRecurrence {
  id String @id @default(uuid()) @db.Uuid
  organizationId String @db.Uuid
  projectId String? @db.Uuid
  serviceId String? @db.Uuid
  createdById String @db.Uuid
  title String @db.VarChar(180)
  description String? @db.VarChar(2000)
  priority TaskPriority @default(MEDIUM)
  assigneeIds String[] @db.Uuid
  frequency RecurrenceFrequency
  interval Int @default(1)
  timezone String @db.VarChar(80)
  anchorAt DateTime @db.Timestamptz(6)
  nextRunAt DateTime @db.Timestamptz(6)
  dueOffsetDays Int @default(0)
  enabled Boolean @default(true)
  version Int @default(1)
  createdAt DateTime @default(now()) @db.Timestamptz(6)
  updatedAt DateTime @updatedAt @db.Timestamptz(6)
  organization Organization @relation(fields:[organizationId],references:[id],onDelete:Restrict)
  project Project? @relation(fields:[projectId],references:[id],onDelete:Restrict)
  service ClientService? @relation(fields:[serviceId],references:[id],onDelete:Restrict)
  creator User @relation(fields:[createdById],references:[id],onDelete:Restrict)
  occurrences Task[]
  @@index([enabled,nextRunAt])
  @@index([organizationId,createdAt])
}

// Module 12: client-specific content workflow with immutable snapshots per revision.
model ContentPost {
  id String @id @default(uuid()) @db.Uuid
  organizationId String @db.Uuid
  clientId String @db.Uuid
  projectId String? @db.Uuid
  createdById String @db.Uuid
  ownerId String @db.Uuid
  publishedById String? @db.Uuid
  approvalRequestId String? @unique @db.Uuid
  title String @db.VarChar(180)
  caption String @db.Text
  hashtags String[] @default([])
  platform ContentPlatform
  format ContentFormat
  status ContentStatus @default(IDEA)
  publishAt DateTime? @db.Timestamptz(6)
  publishedAt DateTime? @db.Timestamptz(6)
  publishedUrl String? @db.VarChar(1000)
  version Int @default(1)
  revision Int @default(1)
  createdAt DateTime @default(now()) @db.Timestamptz(6)
  updatedAt DateTime @updatedAt @db.Timestamptz(6)
  organization Organization @relation(fields:[organizationId],references:[id],onDelete:Restrict)
  client Client @relation(fields:[clientId],references:[id],onDelete:Restrict)
  project Project? @relation(fields:[projectId],references:[id],onDelete:Restrict)
  creator User @relation("ContentCreator",fields:[createdById],references:[id],onDelete:Restrict)
  owner User @relation("ContentOwner",fields:[ownerId],references:[id],onDelete:Restrict)
  publisher User? @relation("ContentPublisher",fields:[publishedById],references:[id],onDelete:Restrict)
  approvalRequest ApprovalRequest? @relation("ContentCurrentApproval",fields:[approvalRequestId],references:[id],onDelete:Restrict)
  assets ContentPostAsset[]
  revisions ContentPostRevision[]
  @@index([organizationId,publishAt,status])
  @@index([organizationId,clientId,publishAt])
  @@index([organizationId,ownerId,status])
}

model ContentPostAsset {
  postId String @db.Uuid
  assetId String @db.Uuid
  sortOrder Int @default(0)
  post ContentPost @relation(fields:[postId],references:[id],onDelete:Cascade)
  asset Asset @relation(fields:[assetId],references:[id],onDelete:Restrict)
  @@id([postId,assetId])
  @@index([assetId])
}

model ContentPostRevision {
  id String @id @default(uuid()) @db.Uuid
  postId String @db.Uuid
  revision Int
  snapshot Json
  actorId String @db.Uuid
  createdAt DateTime @default(now()) @db.Timestamptz(6)
  post ContentPost @relation(fields:[postId],references:[id],onDelete:Restrict)
  @@unique([postId,revision])
  @@index([postId,createdAt])
}

// Module 13. Issued document snapshots are immutable; void only before collection.
// Money is PostgreSQL Decimal(19,4), never JS floating point during posting.
model InvoiceCounter {
 organizationId String @id @db.Uuid
 nextNumber Int @default(0)
 organization Organization @relation(fields:[organizationId],references:[id],onDelete:Restrict)
}

model Invoice {
 id String @id @default(uuid()) @db.Uuid
 organizationId String @db.Uuid
 clientId String @db.Uuid
 createdById String @db.Uuid
 issuedById String? @db.Uuid
 scheduleId String? @db.Uuid
 scheduledFor DateTime? @db.Timestamptz(6)
 number String? @db.VarChar(40)
 status InvoiceStatus @default(DRAFT)
 sellerName String @db.VarChar(180)
 sellerAddress String @db.VarChar(500)
 sellerTaxId String? @db.VarChar(40)
 buyerName String @db.VarChar(180)
 buyerAddress String? @db.VarChar(500)
 currencyCode String @default("INR") @db.VarChar(3)
 issuedOn DateTime? @db.Date
 dueOn DateTime @db.Date
 subtotal Decimal @default(0) @db.Decimal(19,4)
 taxTotal Decimal @default(0) @db.Decimal(19,4)
 total Decimal @default(0) @db.Decimal(19,4)
 paidTotal Decimal @default(0) @db.Decimal(19,4)
 notes String? @db.VarChar(2000)
 version Int @default(1)
 createdAt DateTime @default(now()) @db.Timestamptz(6)
 updatedAt DateTime @updatedAt @db.Timestamptz(6)
 organization Organization @relation(fields:[organizationId],references:[id],onDelete:Restrict)
 client Client @relation(fields:[clientId],references:[id],onDelete:Restrict)
 creator User @relation("InvoiceCreator",fields:[createdById],references:[id],onDelete:Restrict)
 issuer User? @relation("InvoiceIssuer",fields:[issuedById],references:[id],onDelete:Restrict)
 schedule BillingSchedule? @relation(fields:[scheduleId],references:[id],onDelete:Restrict)
 lines InvoiceLine[]
 allocations PaymentAllocation[]
 revenueRecognitions RevenueRecognition[]
 @@unique([organizationId,number])
 @@unique([scheduleId,scheduledFor])
 @@index([organizationId,status,dueOn])
 @@index([organizationId,clientId,createdAt])
}

model InvoiceLine {
 id String @id @default(uuid()) @db.Uuid
 invoiceId String @db.Uuid
 position Int
 description String @db.VarChar(500)
 quantity Decimal @db.Decimal(12,2)
 unitPrice Decimal @db.Decimal(19,4)
 taxRate Decimal @default(0) @db.Decimal(5,2)
 net Decimal @db.Decimal(19,4)
 tax Decimal @db.Decimal(19,4)
 total Decimal @db.Decimal(19,4)
 invoice Invoice @relation(fields:[invoiceId],references:[id],onDelete:Restrict)
 @@unique([invoiceId,position])
}

model Payment {
 id String @id @default(uuid()) @db.Uuid
 organizationId String @db.Uuid
 clientId String @db.Uuid
 recordedById String @db.Uuid
 verifiedById String? @db.Uuid
 ledgerEntryId String? @unique @db.Uuid
 categoryId String @db.Uuid
 idempotencyKey String @db.Uuid
 amount Decimal @db.Decimal(19,4)
 currencyCode String @default("INR") @db.VarChar(3)
 receivedOn DateTime @db.Date
 method FinanceMethod
 reference String @db.VarChar(180)
 status PaymentStatus @default(PENDING)
 verifiedAt DateTime? @db.Timestamptz(6)
 version Int @default(1)
 createdAt DateTime @default(now()) @db.Timestamptz(6)
 organization Organization @relation(fields:[organizationId],references:[id],onDelete:Restrict)
 client Client @relation(fields:[clientId],references:[id],onDelete:Restrict)
 recorder User @relation("PaymentRecorder",fields:[recordedById],references:[id],onDelete:Restrict)
 verifier User? @relation("PaymentVerifier",fields:[verifiedById],references:[id],onDelete:Restrict)
 category FinancialCategory @relation(fields:[categoryId],references:[id],onDelete:Restrict)
 ledgerEntry FinancialTransaction? @relation("PaymentLedgerEntry",fields:[ledgerEntryId],references:[id],onDelete:Restrict)
 allocations PaymentAllocation[]
 @@unique([organizationId,idempotencyKey])
 @@unique([organizationId,method,reference])
 @@index([organizationId,status,createdAt])
 @@index([organizationId,clientId,receivedOn])
}

model PaymentAllocation {
 paymentId String @db.Uuid
 invoiceId String @db.Uuid
 amount Decimal @db.Decimal(19,4)
 payment Payment @relation(fields:[paymentId],references:[id],onDelete:Restrict)
 invoice Invoice @relation(fields:[invoiceId],references:[id],onDelete:Restrict)
 @@id([paymentId,invoiceId])
 @@index([invoiceId])
}

model BillingSchedule {
 id String @id @default(uuid()) @db.Uuid
 organizationId String @db.Uuid
 clientId String @db.Uuid
 createdById String @db.Uuid
 sellerName String @db.VarChar(180)
 sellerAddress String @db.VarChar(500)
 sellerTaxId String? @db.VarChar(40)
 buyerName String @db.VarChar(180)
 buyerAddress String? @db.VarChar(500)
 notes String? @db.VarChar(2000)
 lines Json
 frequency BillingFrequency
 anchorAt DateTime @db.Timestamptz(6)
 nextRunAt DateTime @db.Timestamptz(6)
 dueAfterDays Int @default(14)
 enabled Boolean @default(true)
 version Int @default(1)
 createdAt DateTime @default(now()) @db.Timestamptz(6)
 updatedAt DateTime @updatedAt @db.Timestamptz(6)
 organization Organization @relation(fields:[organizationId],references:[id],onDelete:Restrict)
 client Client @relation(fields:[clientId],references:[id],onDelete:Restrict)
 creator User @relation(fields:[createdById],references:[id],onDelete:Restrict)
 drafts Invoice[]
 @@index([enabled,nextRunAt])
 @@index([organizationId,clientId])
}

// Module 14: cost attribution of already-posted expense ledger entries.
model CostAllocation {
  expenseId String @db.Uuid
  clientId String @db.Uuid
  projectId String? @db.Uuid
  organizationId String @db.Uuid
  amount Decimal @db.Decimal(19,4)
  note String? @db.VarChar(500)
  createdAt DateTime @default(now()) @db.Timestamptz(6)
  updatedAt DateTime @updatedAt @db.Timestamptz(6)
  expense FinancialTransaction @relation(fields:[expenseId],references:[id],onDelete:Restrict)
  client Client @relation(fields:[clientId],references:[id],onDelete:Restrict)
  project Project? @relation(fields:[projectId],references:[id],onDelete:Restrict)
  organization Organization @relation(fields:[organizationId],references:[id],onDelete:Restrict)
  @@id([expenseId,clientId])
  @@index([organizationId,clientId])
  @@index([projectId])
}

model RevenueRecognition {
  id String @id @default(uuid()) @db.Uuid
  organizationId String @db.Uuid
  invoiceId String @db.Uuid
  clientId String @db.Uuid
  createdById String @db.Uuid
  idempotencyKey String @db.Uuid
  recognizedOn DateTime @db.Date
  amount Decimal @db.Decimal(19,4)
  note String @db.VarChar(500)
  reversalOfId String? @unique @db.Uuid
  createdAt DateTime @default(now()) @db.Timestamptz(6)
  organization Organization @relation(fields:[organizationId],references:[id],onDelete:Restrict)
  invoice Invoice @relation(fields:[invoiceId],references:[id],onDelete:Restrict)
  client Client @relation(fields:[clientId],references:[id],onDelete:Restrict)
  creator User @relation(fields:[createdById],references:[id],onDelete:Restrict)
  reversalOf RevenueRecognition? @relation("RecognitionReversal",fields:[reversalOfId],references:[id],onDelete:Restrict)
  reversal RevenueRecognition? @relation("RecognitionReversal")
  @@unique([organizationId,idempotencyKey])
  @@index([organizationId,clientId,recognizedOn])
  @@index([invoiceId,recognizedOn])
}

// Module 15: organization billing configuration; existing invoice snapshots remain unchanged.
model OrganizationBillingSettings {
  organizationId String @id @db.Uuid
  invoicePrefix String @default("INV") @db.VarChar(12)
  defaultDueDays Int @default(14)
  paymentInstructions String? @db.VarChar(1000)
  version Int @default(1)
  createdAt DateTime @default(now()) @db.Timestamptz(6)
  updatedAt DateTime @updatedAt @db.Timestamptz(6)
  organization Organization @relation(fields:[organizationId],references:[id],onDelete:Restrict)
}

// Module 16: private per-recipient alerts; dedupe keys make BullMQ retries idempotent.
model Notification {
  id String @id @default(uuid()) @db.Uuid
  organizationId String @db.Uuid
  recipientId String @db.Uuid
  dedupeKey String @db.VarChar(180)
  kind String @db.VarChar(40)
  title String @db.VarChar(160)
  body String @db.VarChar(300)
  href String @db.VarChar(160)
  readAt DateTime? @db.Timestamptz(6)
  createdAt DateTime @default(now()) @db.Timestamptz(6)
  organization Organization @relation(fields:[organizationId],references:[id],onDelete:Restrict)
  recipient User @relation(fields:[recipientId],references:[id],onDelete:Restrict)
  @@unique([organizationId,recipientId,dedupeKey])
  @@index([organizationId,recipientId,createdAt,id])
  @@index([organizationId,recipientId,readAt])
}

// Module 17: deployment/worker liveness, never customer data.
model WebPushSubscription {
  id String @id @default(uuid()) @db.Uuid
  organizationId String @db.Uuid
  userId String @db.Uuid
  endpoint String @db.Text
  endpointHash String @unique @db.VarChar(64)
  createdAt DateTime @default(now()) @db.Timestamptz(6)
  user User @relation(fields:[userId],references:[id],onDelete:Cascade)
  @@index([organizationId,userId])
}

model ServiceHeartbeat {
  service String @id @db.VarChar(40)
  startedAt DateTime @default(now()) @db.Timestamptz(6)
  lastSeenAt DateTime @default(now()) @db.Timestamptz(6)
  updatedAt DateTime @updatedAt @db.Timestamptz(6)
}

 
// Personal workspace notes: tenant and owner isolation, CAS revision for safe autosave.
model PersonalNote {
  kind String @default("handwritten") @db.VarChar(16)
  id String @id @default(uuid()) @db.Uuid
  organizationId String @db.Uuid
  ownerId String @db.Uuid
  title String @default("Untitled") @db.VarChar(180)
  body String @default("") @db.Text
  strokes String @default("[]") @db.Text
  pages String @default("[]") @db.Text
  notebookId String? @db.Uuid
  starred Boolean @default(false)
  deletedAt DateTime? @db.Timestamptz(6)
  version Int @default(1)
  createdAt DateTime @default(now()) @db.Timestamptz(6)
  updatedAt DateTime @updatedAt @db.Timestamptz(6)
  organization Organization @relation(fields:[organizationId],references:[id],onDelete:Restrict)
  owner User @relation(fields:[ownerId],references:[id],onDelete:Restrict)
  @@index([organizationId,ownerId,updatedAt,id])
  @@index([organizationId,ownerId,deletedAt])
}


// User-owned notebook organization. Existing PersonalNote records remain valid.
model PersonalNotebook {
  id String @id @default(uuid()) @db.Uuid
  organizationId String @db.Uuid
  ownerId String @db.Uuid
  name String @db.VarChar(100)
  color String @default("#8C45DB") @db.VarChar(7)
  createdAt DateTime @default(now()) @db.Timestamptz(6)
  @@index([organizationId,ownerId,name])
}

// Private, organization-bound direct messages. Sharing a note never grants access to its source.
model WorkspaceMessage {
 id String @id @default(uuid()) @db.Uuid
 organizationId String @db.Uuid
 senderId String @db.Uuid
 recipientId String @db.Uuid
 text String @default("") @db.Text
 noteSnapshot Json?
 attachment Json?
 createdAt DateTime @default(now()) @db.Timestamptz(6)
 readAt DateTime? @db.Timestamptz(6)
 sender User @relation("WorkspaceMessageSender", fields:[senderId],references:[id],onDelete:Cascade)
 recipient User @relation("WorkspaceMessageRecipient", fields:[recipientId],references:[id],onDelete:Cascade)
 @@index([organizationId,senderId,recipientId,createdAt])
 @@index([organizationId,recipientId,createdAt])
}


// Per-founder OAuth grants for the private ChatGPT CRM MCP. Never store bearer secrets in plaintext.
// This integration does not reuse interactive browser refresh sessions.
model ChatGptOAuthClient {
  id           String   @id @db.VarChar(120)
  redirectUris String[]
  createdAt    DateTime @default(now()) @db.Timestamptz(6)
}

model ChatGptOAuthCode {
  codeHash       String    @id @db.VarChar(64)
  clientId       String    @db.VarChar(120)
  redirectUri    String    @db.VarChar(1000)
  userId         String    @db.Uuid
  organizationId String    @db.Uuid
  userAuthVersion Int
  codeChallenge  String    @db.VarChar(128)
  resource       String    @db.VarChar(1000)
  scopes         String[]
  expiresAt      DateTime  @db.Timestamptz(6)
  usedAt         DateTime? @db.Timestamptz(6)
  createdAt      DateTime  @default(now()) @db.Timestamptz(6)
  @@index([expiresAt])
}

model ChatGptGrant {
  id               String    @id @default(uuid()) @db.Uuid
  clientId         String    @db.VarChar(120)
  userId           String    @db.Uuid
  organizationId   String    @db.Uuid
  userAuthVersion  Int
  scopes           String[]
  resource         String    @db.VarChar(1000)
  accessTokenHash  String?   @unique @db.VarChar(64)
  refreshTokenHash String?   @unique @db.VarChar(64)
  accessExpiresAt  DateTime  @db.Timestamptz(6)
  refreshExpiresAt DateTime  @db.Timestamptz(6)
  revokedAt        DateTime? @db.Timestamptz(6)
  lastUsedAt       DateTime? @db.Timestamptz(6)
  createdAt        DateTime  @default(now()) @db.Timestamptz(6)
  @@index([organizationId, userId, createdAt])
}

model ChatGptWrite {
  id             String   @id @default(uuid()) @db.Uuid
  grantId        String   @db.Uuid
  key            String   @db.VarChar(80)
  toolName       String   @db.VarChar(100)
  payloadHash    String   @db.VarChar(64)
  state          String   @default("PENDING") @db.VarChar(16)
  result         Json?
  createdAt      DateTime @default(now()) @db.Timestamptz(6)
  @@unique([grantId, key])
}


/// Immutable, numbered quotation snapshots. Draft invoices are unrelated.
model Quotation {
  id             String       @id @default(uuid()) @db.Uuid
  organizationId String       @db.Uuid
  createdById    String       @db.Uuid
  quoteNumber    String       @db.VarChar(36)
  clientName     String       @db.VarChar(160)
  quoteDate      DateTime     @db.Date
  validThrough DateTime @db.Date
  serviceFee     Decimal      @db.Decimal(19, 2)
  adBudget       Decimal      @db.Decimal(19, 2)
  taxAmount      Decimal      @db.Decimal(19, 2)
  total          Decimal      @db.Decimal(19, 2)
  clientId String? @db.Uuid
  leadId String? @db.Uuid
  revisionOfId String? @db.Uuid
  payload Json
  createdAt      DateTime     @default(now()) @db.Timestamptz(6)
  organization   Organization @relation(fields: [organizationId], references: [id], onDelete: Restrict)
  createdBy      User         @relation("QuotationCreator", fields: [createdById], references: [id], onDelete: Restrict)

  @@unique([organizationId, quoteNumber])
  @@index([organizationId, createdAt])
  @@index([organizationId, validThrough])
}


/// Immutable agency/client service-agreement snapshots; signatures are completed outside the app.
model Agreement {
  id              String       @id @default(uuid()) @db.Uuid
  organizationId  String       @db.Uuid
  createdById     String       @db.Uuid
  agreementNumber String       @db.VarChar(36)
  clientName      String       @db.VarChar(160)
  agreementDate   DateTime     @db.Date
  startDate       DateTime     @db.Date
  endDate         DateTime     @db.Date
  serviceFee      Decimal      @db.Decimal(19, 2)
  adBudget        Decimal      @db.Decimal(19, 2)
  total           Decimal      @db.Decimal(19, 2)
  clientId String? @db.Uuid
  leadId String? @db.Uuid
  revisionOfId String? @db.Uuid
  sourceQuotationId String? @db.Uuid
  payload Json
  createdAt       DateTime     @default(now()) @db.Timestamptz(6)
  organization    Organization @relation(fields: [organizationId], references: [id], onDelete: Restrict)
  createdBy       User         @relation("AgreementCreator", fields: [createdById], references: [id], onDelete: Restrict)

  @@unique([organizationId, agreementNumber])
  @@index([organizationId, createdAt])
}


// One branded, durable review card per DigiMarket client. Public URLs use random slugs.
model ReviewCard {
  id String @id @default(uuid()) @db.Uuid
  organizationId String @db.Uuid
  clientId String @unique @db.Uuid
  createdById String @db.Uuid
  slug String @unique @db.VarChar(48)
  businessName String @db.VarChar(180)
  googleReviewUrl String @db.VarChar(1000)
  businessDetails String @default("") @db.VarChar(1200)
  logoUrl String? @db.VarChar(1000)
  accentColor String @default("#A855F7") @db.VarChar(7)
  language String @default("English") @db.VarChar(12)
  enabled Boolean @default(true)
  generationCount Int @default(0)
  createdAt DateTime @default(now()) @db.Timestamptz(6)
  updatedAt DateTime @updatedAt @db.Timestamptz(6)
  organization Organization @relation(fields:[organizationId],references:[id],onDelete:Restrict)
  client Client @relation(fields:[clientId],references:[id],onDelete:Restrict)
  creator User @relation("ReviewCardCreator",fields:[createdById],references:[id],onDelete:Restrict)
  events ReviewCardEvent[]
  @@index([organizationId,createdAt])
}

// Scan and click counts only: no customer identities or submitted review contents.
model ReviewCardEvent {
  id String @id @default(uuid()) @db.Uuid
  cardId String @db.Uuid
  kind String @db.VarChar(16)
  createdAt DateTime @default(now()) @db.Timestamptz(6)
  card ReviewCard @relation(fields:[cardId],references:[id],onDelete:Cascade)
  @@index([cardId,kind,createdAt])
}

// Salary funding is tracked separately from standard finance income/expenses.
// A founder-paid salary is one company cost, even if multiple founders fund it.
// Founder salary receipts are never FinancialTransaction income records.
enum SalaryPaymentStatus {
  PAID
  VOID
}

model SalaryFundingAccount {
  id String @id @default(uuid()) @db.Uuid
  organizationId String @db.Uuid
  founderUserId String @db.Uuid
  createdById String @db.Uuid
  name String @db.VarChar(100)
  normalizedName String @db.VarChar(100)
  openingBalance Decimal @default(0) @db.Decimal(19,2)
  availableBalance Decimal @default(0) @db.Decimal(19,2)
  active Boolean @default(true)
  createdAt DateTime @default(now()) @db.Timestamptz(6)
  updatedAt DateTime @updatedAt @db.Timestamptz(6)
  organization Organization @relation(fields:[organizationId],references:[id],onDelete:Restrict)
  founder User @relation("SalaryAccountFounder",fields:[founderUserId],references:[id],onDelete:Restrict)
  creator User @relation("SalaryAccountCreator",fields:[createdById],references:[id],onDelete:Restrict)
  credits SalaryFundingCredit[]
  allocations SalaryFundingAllocation[]
  @@unique([organizationId,founderUserId,normalizedName])
  @@index([organizationId,founderUserId])
}

model SalaryFundingCredit {
  id String @id @default(uuid()) @db.Uuid
  organizationId String @db.Uuid
  accountId String @db.Uuid
  recordedById String @db.Uuid
  amount Decimal @db.Decimal(19,2)
  recordedOn DateTime @db.Date
  description String? @db.VarChar(250)
  createdAt DateTime @default(now()) @db.Timestamptz(6)
  organization Organization @relation(fields:[organizationId],references:[id],onDelete:Restrict)
  account SalaryFundingAccount @relation(fields:[accountId],references:[id],onDelete:Restrict)
  recorder User @relation("SalaryCreditRecorder",fields:[recordedById],references:[id],onDelete:Restrict)
  @@index([organizationId,recordedOn])
  @@index([accountId,createdAt])
}

model SalaryPayment {
  reversesId String? @unique @db.Uuid
  reverses SalaryPayment? @relation("SalaryReversal",fields:[reversesId],references:[id],onDelete:Restrict)
  reversedBy SalaryPayment? @relation("SalaryReversal")
  id String @id @default(uuid()) @db.Uuid
  organizationId String @db.Uuid
  recipientUserId String @db.Uuid
  createdById String @db.Uuid
  idempotencyKey String @db.Uuid
  amount Decimal @db.Decimal(19,2)
  salaryMonth String @db.VarChar(7)
  paidOn DateTime @db.Date
  method FinanceMethod
  reference String? @db.VarChar(160)
  note String? @db.VarChar(500)
  status SalaryPaymentStatus @default(PAID)
  voidedAt DateTime? @db.Timestamptz(6)
  voidedById String? @db.Uuid
  voidReason String? @db.VarChar(500)
  createdAt DateTime @default(now()) @db.Timestamptz(6)
  organization Organization @relation(fields:[organizationId],references:[id],onDelete:Restrict)
  recipient User @relation("SalaryPaymentRecipient",fields:[recipientUserId],references:[id],onDelete:Restrict)
  recorder User @relation("SalaryPaymentRecorder",fields:[createdById],references:[id],onDelete:Restrict)
  voider User? @relation("SalaryPaymentVoider",fields:[voidedById],references:[id],onDelete:Restrict)
  allocations SalaryFundingAllocation[]
  @@unique([organizationId,idempotencyKey])
  @@index([organizationId,status,paidOn])
  @@index([organizationId,recipientUserId,paidOn])
}

model SalaryFundingAllocation {
  moneyAccountId String? @db.Uuid
  moneyAccount MoneyAccount? @relation(fields:[moneyAccountId],references:[id],onDelete:Restrict)
  id String @id @default(uuid()) @db.Uuid
  paymentId String @db.Uuid
  accountId String @db.Uuid
  amount Decimal @db.Decimal(19,2)
  payment SalaryPayment @relation(fields:[paymentId],references:[id],onDelete:Restrict)
  account SalaryFundingAccount @relation(fields:[accountId],references:[id],onDelete:Restrict)
  @@unique([paymentId,accountId])
  @@index([accountId])
}

 
// Inventory of finished videos per client, month and seven-day month bucket.
// readyAdded and delivered are weekly movements, not repeated stock snapshots.
model ClientVideoWeek {
  id String @id @default(uuid()) @db.Uuid
  organizationId String @db.Uuid
  clientId String @db.Uuid
  month String @db.VarChar(7)
  week Int
  periodFrom DateTime? @db.Date
  periodTo DateTime? @db.Date
  readyAdded Int @default(0)
  delivered Int @default(0)
  note String? @db.VarChar(500)
  version Int @default(1)
  updatedById String @db.Uuid
  createdAt DateTime @default(now()) @db.Timestamptz(6)
  updatedAt DateTime @updatedAt @db.Timestamptz(6)
  organization Organization @relation(fields:[organizationId],references:[id],onDelete:Restrict)
  client Client @relation(fields:[clientId],references:[id],onDelete:Restrict)
  updatedBy User @relation("ClientVideoWeekUpdater",fields:[updatedById],references:[id],onDelete:Restrict)
  @@unique([clientId,month,week])
  @@index([organizationId,month])
  @@index([clientId,month])
}

model ClientPostWeek {
  id String @id @default(uuid()) @db.Uuid
  organizationId String @db.Uuid
  clientId String @db.Uuid
  month String @db.VarChar(7)
  week Int
  periodFrom DateTime? @db.Date
  periodTo DateTime? @db.Date
  readyAdded Int @default(0)
  delivered Int @default(0)
  note String? @db.VarChar(500)
  // Independent festival-post movements. Never part of regular-post stock.
  festivalReadyAdded Int @default(0)
  festivalDelivered Int @default(0)
  festivalNote String? @db.VarChar(500)
  version Int @default(1)
  updatedById String @db.Uuid
  createdAt DateTime @default(now()) @db.Timestamptz(6)
  updatedAt DateTime @updatedAt @db.Timestamptz(6)
  organization Organization @relation(fields:[organizationId],references:[id],onDelete:Restrict)
  client Client @relation(fields:[clientId],references:[id],onDelete:Restrict)
  updatedBy User @relation("ClientPostWeekUpdater",fields:[updatedById],references:[id],onDelete:Restrict)
  @@unique([clientId,month,week])
  @@index([organizationId,month])
  @@index([clientId,month])
}

// Informational founder-to-founder settlement memo. Never a FinancialTransaction.
// Does not enter company assets, Net posted, salary funding, or any totals.
model InternalSettlement {
  id String @id @default(uuid()) @db.Uuid
  organizationId String @db.Uuid
  senderId String @db.Uuid
  recipientId String @db.Uuid
  idempotencyKey String @db.Uuid
  amount Decimal @db.Decimal(19,2)
  occurredOn DateTime @db.Date
  method FinanceMethod
  note String? @db.VarChar(500)
  voidedAt DateTime? @db.Timestamptz(6)
  voidedById String? @db.Uuid
  voidReason String? @db.VarChar(500)
  createdAt DateTime @default(now()) @db.Timestamptz(6)
  organization Organization @relation(fields:[organizationId],references:[id],onDelete:Restrict)
  sender User @relation("InternalSettlementSender",fields:[senderId],references:[id],onDelete:Restrict)
  recipient User @relation("InternalSettlementRecipient",fields:[recipientId],references:[id],onDelete:Restrict)
  voider User? @relation("InternalSettlementVoider",fields:[voidedById],references:[id],onDelete:Restrict)
  @@unique([organizationId,idempotencyKey])
  @@index([organizationId,senderId,createdAt])
  @@index([organizationId,recipientId,createdAt])
}


enum FinancialCategoryPurpose {
  GENERAL
  META_ADS
  SALARY
}
enum MoneyAccountKind {
  BANK
  CASH
  UPI
  FOUNDER
}
enum ClientFundKind {
  TOPUP
  REFUND
  REVERSAL
}
model MoneyAccount {
  id String @id @default(uuid()) @db.Uuid
  organizationId String @db.Uuid
  name String @db.VarChar(120)
  normalizedName String @db.VarChar(120)
  kind MoneyAccountKind
  ownerUserId String? @db.Uuid
  createdById String @db.Uuid
  openingOn DateTime @db.Date
  openingBalance Decimal @db.Decimal(19,4)
  active Boolean @default(true)
  createdAt DateTime @default(now()) @db.Timestamptz(6)
  organization Organization @relation(fields:[organizationId],references:[id],onDelete:Restrict)
  owner User? @relation("MoneyAccountOwner",fields:[ownerUserId],references:[id],onDelete:Restrict)
  creator User @relation("MoneyAccountCreator",fields:[createdById],references:[id],onDelete:Restrict)
  financeEntries FinancialTransaction[]
  salaryAllocations SalaryFundingAllocation[]
  clientFunds ClientFundEntry[]
  transfersOut MoneyTransfer[] @relation("MoneyTransferFrom")
  transfersIn MoneyTransfer[] @relation("MoneyTransferTo")
  reconciliations MoneyReconciliation[]
  @@unique([organizationId,normalizedName])
  @@index([organizationId,kind])
}
model ClientFundEntry {
  id String @id @default(uuid()) @db.Uuid
  organizationId String @db.Uuid
  clientId String @db.Uuid
  moneyAccountId String @db.Uuid
  recordedById String @db.Uuid
  idempotencyKey String @db.Uuid
  kind ClientFundKind
  amount Decimal @db.Decimal(19,4)
  occurredOn DateTime @db.Date
  reference String? @db.VarChar(160)
  note String @db.VarChar(500)
  reversesId String? @unique @db.Uuid
  createdAt DateTime @default(now()) @db.Timestamptz(6)
  organization Organization @relation(fields:[organizationId],references:[id],onDelete:Restrict)
  client Client @relation(fields:[clientId],references:[id],onDelete:Restrict)
  account MoneyAccount @relation(fields:[moneyAccountId],references:[id],onDelete:Restrict)
  recorder User @relation(fields:[recordedById],references:[id],onDelete:Restrict)
  reverses ClientFundEntry? @relation("ClientFundReversal",fields:[reversesId],references:[id],onDelete:Restrict)
  reversedBy ClientFundEntry? @relation("ClientFundReversal")
  @@unique([organizationId,idempotencyKey])
  @@index([organizationId,clientId,occurredOn])
  @@index([moneyAccountId,occurredOn])
}
model MoneyTransfer {
  id String @id @default(uuid()) @db.Uuid
  organizationId String @db.Uuid
  fromAccountId String @db.Uuid
  toAccountId String @db.Uuid
  recordedById String @db.Uuid
  idempotencyKey String @db.Uuid
  amount Decimal @db.Decimal(19,4)
  occurredOn DateTime @db.Date
  note String @db.VarChar(500)
  reversesId String? @unique @db.Uuid
  createdAt DateTime @default(now()) @db.Timestamptz(6)
  organization Organization @relation(fields:[organizationId],references:[id],onDelete:Restrict)
  fromAccount MoneyAccount @relation("MoneyTransferFrom",fields:[fromAccountId],references:[id],onDelete:Restrict)
  toAccount MoneyAccount @relation("MoneyTransferTo",fields:[toAccountId],references:[id],onDelete:Restrict)
  recorder User @relation(fields:[recordedById],references:[id],onDelete:Restrict)
  reverses MoneyTransfer? @relation("MoneyTransferReversal",fields:[reversesId],references:[id],onDelete:Restrict)
  reversedBy MoneyTransfer? @relation("MoneyTransferReversal")
  @@unique([organizationId,idempotencyKey])
  @@index([organizationId,occurredOn])
}
model MoneyReconciliation {
  id String @id @default(uuid()) @db.Uuid
  organizationId String @db.Uuid
  moneyAccountId String @db.Uuid
  reconciledById String @db.Uuid
  asOf DateTime @db.Date
  statementBalance Decimal @db.Decimal(19,4)
  expectedBalance Decimal @db.Decimal(19,4)
  note String @db.VarChar(500)
  createdAt DateTime @default(now()) @db.Timestamptz(6)
  organization Organization @relation(fields:[organizationId],references:[id],onDelete:Restrict)
  account MoneyAccount @relation(fields:[moneyAccountId],references:[id],onDelete:Restrict)
  reconciler User @relation(fields:[reconciledById],references:[id],onDelete:Restrict)
  @@unique([moneyAccountId,asOf])
  @@index([organizationId,asOf])
}
model FinancePeriodClose {
  id String @id @default(uuid()) @db.Uuid
  organizationId String @db.Uuid
  from DateTime @db.Date
  to DateTime @db.Date
  closedById String @db.Uuid
  snapshot Json
  note String @db.VarChar(500)
  closedAt DateTime @default(now()) @db.Timestamptz(6)
  organization Organization @relation(fields:[organizationId],references:[id],onDelete:Restrict)
  closer User @relation(fields:[closedById],references:[id],onDelete:Restrict)
  @@unique([organizationId,from])
  @@index([organizationId,to])
}

model DocumentDraft {
  organizationId String @db.Uuid
  userId String @db.Uuid
  kind String @db.VarChar(16)
  payload Json
  links Json
  updatedAt DateTime @updatedAt @db.Timestamptz(6)
  organization Organization @relation(fields:[organizationId], references:[id], onDelete: Restrict)
  user User @relation(fields:[userId], references:[id], onDelete: Restrict)
  @@id([organizationId,userId,kind])
}

// One independent influencer video total per actual client service cycle.
model ClientInfluencerCycle {
  id String @id @default(uuid()) @db.Uuid
  organizationId String @db.Uuid
  clientId String @db.Uuid
  cycleStart DateTime @db.Date
  videoCount Int @default(0)
  note String? @db.VarChar(500)
  version Int @default(1)
  updatedById String @db.Uuid
  createdAt DateTime @default(now()) @db.Timestamptz(6)
  updatedAt DateTime @updatedAt @db.Timestamptz(6)
  organization Organization @relation(fields:[organizationId],references:[id],onDelete:Restrict)
  client Client @relation(fields:[clientId],references:[id],onDelete:Restrict)
  updatedBy User @relation("ClientInfluencerCycleUpdater",fields:[updatedById],references:[id],onDelete:Restrict)
  @@unique([clientId,cycleStart])
  @@index([organizationId,cycleStart])
}

model ClientWorkCycle {
  id String @id @default(uuid()) @db.Uuid
  clientId String @db.Uuid
  name String @db.VarChar(100)
  startOn DateTime @db.Date
  endOn DateTime @db.Date
  createdAt DateTime @default(now()) @db.Timestamptz(6)
  client Client @relation(fields:[clientId],references:[id],onDelete:Restrict)
  @@unique([clientId,startOn])
}
