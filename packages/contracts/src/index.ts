export * from "./business-period";
export * from "./business-types";
import {leadCycleKeySchema} from "./business-period";
import { z } from "zod";

export const apiHealthSchema = z.object({
  data: z.object({
    service: z.literal("api"),
    status: z.literal("ok"),
    timestamp: z.iso.datetime(),
  }),
  meta: z.object({
    version: z.literal("v1"),
  }),
});

export type ApiHealth = z.infer<typeof apiHealthSchema>;
export const healthResponseSchema = apiHealthSchema;

export const apiErrorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
  }),
  meta: z.object({ requestId: z.string() }).optional(),
});

export type ApiError = z.infer<typeof apiErrorSchema>;

export const approvalCategorySchema = z.enum(["GENERAL","FINANCE","CONTENT","DELIVERABLE"]);
export type ApprovalCategory = z.infer<typeof approvalCategorySchema>;
export const approvalPolicyInputSchema = z.strictObject({
  name: z.string().trim().min(2).max(160),
  active: z.boolean(),
  approverRoleKeys: z.array(z.enum(["SUPER_ADMIN","ADMIN","FOUNDER"])).min(1).max(3),
});
export type ApprovalPolicyInput = z.infer<typeof approvalPolicyInputSchema>;
export const approvalSubmissionSchema = z.strictObject({
  category: approvalCategorySchema,
  title: z.string().trim().min(4).max(180),
  description: z.string().trim().min(5).max(4000),
});
export type ApprovalSubmission = z.infer<typeof approvalSubmissionSchema>;
export const approvalDecisionSchema = z.strictObject({
  outcome: z.enum(["APPROVED","REJECTED"]),
  reason: z.string().trim().max(1000).optional(),
}).refine((data) => data.outcome !== "REJECTED" || Boolean(data.reason?.trim()), {
  message: "Reason required for rejection",
});
export type ApprovalDecisionInput = z.infer<typeof approvalDecisionSchema>;

export const financeKindSchema = z.enum(["INCOME","EXPENSE"]);
export type FinanceKind = z.infer<typeof financeKindSchema>;
export const financeCategoryInputSchema = z.strictObject({
  purpose:z.enum(["GENERAL","META_ADS"]).optional(),
  kind: financeKindSchema,
  name: z.string().trim().min(2).max(120),
});
export type FinanceCategoryInput = z.infer<typeof financeCategoryInputSchema>;
export const financeEntryInputSchema = z.strictObject({
  // Legacy bookkeeping compatibility only; normal finance screens never ask for an account.
  moneyAccountId:z.uuid().optional(),
  kind: financeKindSchema,
  categoryId: z.uuid(),
  // Only Meta Ads expenses may link to a client. Null/absent means agency-funded.
  clientId: z.uuid().nullable().optional(),
  // Legacy callers may send their own ID; the server always assigns the authenticated user on creation.
  enteredById: z.uuid().optional(),
  amount: z.string().regex(/^(?:0|[1-9][0-9]{0,14})(?:[.][0-9]{1,4})?$/),
  occurredOn: z.iso.date(),
  method: z.enum(["CASH","UPI","BANK_TRANSFER","CARD","OTHER"]),
  merchantOrSource: z.string().trim().max(160).optional(),
  description: z.string().trim().max(2000).optional(),
  idempotencyKey: z.uuid(),
  receiptAssetId: z.uuid().nullable().optional(),
});
export type FinanceEntryInput = z.infer<typeof financeEntryInputSchema>;
// Financial administration stays role-protected and audited. No arbitrary status edits.
export const financeCategoryEditSchema=z.strictObject({name:z.string().trim().min(2).max(120)});
export const financeEntryAdminEditSchema=z.strictObject({
  moneyAccountId:z.uuid().nullable().optional(),
  categoryId:z.uuid(),clientId:z.uuid().nullable().optional(),amount:financeEntryInputSchema.shape.amount,
  occurredOn:z.iso.date(),method:financeEntryInputSchema.shape.method,
  merchantOrSource:z.string().trim().max(160),description:z.string().trim().max(2000),
  // Optional for compatibility with existing edit callers. Only admins may change it.
  enteredById:z.uuid().optional(),
});
export type FinanceEntryAdminEdit=z.infer<typeof financeEntryAdminEditSchema>;

export const financeCategoryStatusSchema = z.strictObject({active:z.boolean()});
export const financeViewSchema = z.enum(["mine","all"]);
export const financeBreakdownQuerySchema=z.strictObject({
 kind:financeKindSchema,
 from:z.iso.date(),
 to:z.iso.date(),
 q:z.string().trim().max(100).default(""),
 // Optional drill-down filters apply only to the transaction ledger/CSV.
 personId:z.uuid().optional(),
 categoryId:z.uuid().optional(),
 day:z.iso.date().optional(),
 page:z.coerce.number().int().min(1).max(100000).default(1),
 limit:z.coerce.number().int().min(1).max(100).default(20),
}).refine(x=>x.from<=x.to,{message:"Invalid reporting date range"})
 .refine(x=>!x.day||(x.day>=x.from&&x.day<=x.to),{message:"Day must be inside reporting period"});
export type FinanceBreakdownQuery=z.infer<typeof financeBreakdownQuerySchema>;

// A phone number is all that is required to create a prospect.
export const leadStageSchema = z.enum(["PENDING","YET_TO_CALL","AWAITING_REPLY","CALL_NOT_PICKING","CALL_BUSY","FOLLOW_UP","MEETING_PROCESS","DECISION_PENDING","AGREEMENT_PENDING","APPROVED","REJECTED","EXPIRED","DORMANT"]);
export const leadTemperatureSchema = z.enum(["UNCLASSIFIED","HOT","WARM","COLD"]);
export type LeadTemperature = z.infer<typeof leadTemperatureSchema>;
export const followUpListQuerySchema=z.strictObject({
 cursor:z.uuid().optional(),limit:z.coerce.number().int().min(1).max(100).default(20),
 view:z.enum(["all","overdue","today","upcoming"]).optional(),
 q:z.string().trim().max(100).optional(),temperature:leadTemperatureSchema.optional(),
 from:z.iso.date().optional(),to:z.iso.date().optional(),
 month:z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional(),
}).refine(q=>!q.from||!q.to||q.from<=q.to,"End date precedes start date");
export type FollowUpListQuery=z.infer<typeof followUpListQuerySchema>;
export const meetingTypeSchema=z.enum(["UNSPECIFIED","PHYSICAL","GOOGLE_MEET","PHONE"]);
export const meetingJoinUrlSchema=z.union([z.literal(""),z.url({protocol:/^https$/}).max(1000).refine(value=>{const u=new URL(value);return u.hostname==="meet.google.com"&&!u.username&&!u.password&&!u.port;},"Enter a valid Google Meet link")]);
export const meetingOutcomeSchema=z.enum(["RESCHEDULED","NO_SHOW","DECISION_PENDING","AGREEMENT_PENDING","FOLLOW_UP","APPROVED","REJECTED","DORMANT"]);
export const meetingListQuerySchema=z.strictObject({
 cursor:z.uuid().optional(),limit:z.coerce.number().int().min(1).max(100).default(20),
 view:z.enum(["all","overdue","today","upcoming"]).optional(),q:z.string().trim().max(100).optional(),
 temperature:leadTemperatureSchema.optional(),type:meetingTypeSchema.optional(),
 from:z.iso.date().optional(),to:z.iso.date().optional(),month:z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional(),
}).refine(q=>!q.from||!q.to||q.from<=q.to,"End date precedes start date");

/** Stable discovery IDs are retained across future wording changes. */
export const meetingDiscoveryQuestions = [
 {id:"scope",section:"Business & market",title:"Services & scope",question:"What services and solutions do you offer, and which types of projects do you undertake?"},
 {id:"ideal_customer",section:"Business & market",title:"Ideal customer & priority segment",question:"Who is your ideal customer, and which customer or industry segments are most valuable to you?"},
 {id:"geography",section:"Business & market",title:"Service geography",question:"Which locations can you serve today, and which new markets would you like to enter?"},
 {id:"repeat",section:"Business & market",title:"New vs repeat business",question:"How much business comes from new customers versus repeat orders, upgrades or renewals?"},
 {id:"economics",section:"Project economics",title:"Average and minimum project value",question:"What is your typical order/project value and minimum profitable size? If comfortable, what is the approximate gross contribution?"},
 {id:"capacity",section:"Project economics",title:"Capacity & delivery",question:"How many new projects or customers can you fulfil per month, and what is the usual delivery timeline?"},
 {id:"proof",section:"Project economics",title:"Differentiation & proof",question:"Why do customers choose you, and what case studies, testimonials or project results can demonstrate that?"},
 {id:"sources",section:"Sales & lead funnel",title:"Current lead sources",question:"Where do your enquiries currently come from, and which sources generate the best opportunities?"},
 {id:"volume",section:"Sales & lead funnel",title:"Monthly volume & quality",question:"Approximately how many enquiries do you receive monthly, and what makes one a qualified opportunity?"},
 {id:"conversion",section:"Sales & lead funnel",title:"Enquiry-to-order conversion",question:"Of those enquiries, how many typically turn into quotations and confirmed orders?"},
 {id:"cycle",section:"Sales & lead funnel",title:"Sales cycle & follow-up",question:"What happens after an enquiry arrives, who handles follow-ups, and how long does it usually take to close?"},
 {id:"digital",section:"Marketing & growth",title:"Digital presence & past campaigns",question:"Which website, social channels, Google listing or paid campaigns do you currently use, and what results have you seen?"},
 {id:"goals",section:"Marketing & growth",title:"90-day growth objective",question:"What is your primary measurable goal in the next 90 days, and what is the biggest obstacle?"},
 {id:"budget",section:"Marketing & growth",title:"Monthly investment",question:"What monthly investment range are you comfortable with for marketing services and separate advertising spend?"},
 {id:"decision",section:"Marketing & growth",title:"Decision makers & timing",question:"Who participates in selecting a marketing partner, and when would you ideally make a decision and start?"}
] as const;
export const meetingDiscoveryDataSchema=z.strictObject({
 answers:z.array(z.strictObject({id:z.enum(meetingDiscoveryQuestions.map(q=>q.id)),answer:z.string().max(3000)})).max(15).refine(v=>new Set(v.map(x=>x.id)).size===v.length,"Duplicate question IDs"),
 customQuestions:z.array(z.strictObject({question:z.string().trim().min(1).max(500),answer:z.string().max(3000)})).max(20),
 notes:z.string().max(10000)
});
export type MeetingDiscoveryData=z.infer<typeof meetingDiscoveryDataSchema>;
export const meetingDiscoveryQuerySchema=z.strictObject({scheduledAt:z.iso.datetime()});
export const meetingDiscoverySaveSchema=meetingDiscoveryQuerySchema.extend({revision:z.uuid().nullable(),data:meetingDiscoveryDataSchema});
export type MeetingDiscoverySave=z.infer<typeof meetingDiscoverySaveSchema>;

export const meetingConflictQuerySchema=z.strictObject({id:z.uuid(),on:z.iso.date(),time:z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),duration:z.coerce.number().int().min(15).max(480)});
export type MeetingListQuery=z.infer<typeof meetingListQuerySchema>;
export type MeetingConflictQuery=z.infer<typeof meetingConflictQuerySchema>;
export const leadSourceSchema = z.enum(["COLD_CALL","COLD_MESSAGE","META_LEADS","REFERRAL","GOOGLE_ADS","WHATSAPP_OTHER"]);
export const leadCreateSchema = z.strictObject({
 phone:z.string().trim().min(7).max(40),
 source:leadSourceSchema.optional(),
});
export type LeadCreateInput = z.infer<typeof leadCreateSchema>;
export const leadGoogleMapsUrlSchema = z.union([
 z.literal(""),
 z.url({protocol:/^https?$/}).max(1000).refine(value=>{
   const url=new URL(value),host=url.hostname.toLowerCase();
   return host==="maps.app.goo.gl"||
     (host==="goo.gl"&&url.pathname.startsWith("/maps/"))||
     (/^(?:[a-z0-9-]+\.)*google\.(?:com|co\.in)$/.test(host)&&
       (host.startsWith("maps.google.")||url.pathname.startsWith("/maps")));
 },{message:"Enter a valid Google Maps sharing URL"}),
]);
export const leadUpdateSchema = z.strictObject({
 version:z.number().int().min(1),
 contactName:z.string().trim().max(160).optional(),
 businessName:z.string().trim().max(180).optional(),
 businessType:z.string().trim().max(120).optional(),businessSubtype:z.string().trim().max(120).optional(),
 location:z.string().trim().max(240).optional(),
 googleMapsUrl:leadGoogleMapsUrlSchema.optional(),
 source:leadSourceSchema.optional(),
 status:leadStageSchema.optional(),
 temperature:leadTemperatureSchema.optional(),
 // Calendar date, not browser-local timestamp; persisted in the existing nextFollowUpAt field.
 followUpOn:z.iso.date().nullable().optional(),
 // India-local calendar date and 24-hour time, converted to UTC by the API.
 meetingOn:z.iso.date().nullable().optional(),
 meetingTime:z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/).nullable().optional(),
 meetingType:meetingTypeSchema.optional(),
 meetingJoinUrl:meetingJoinUrlSchema.optional(),
 meetingDurationMinutes:z.number().int().min(15).max(480).optional(),
 meetingOutcome:meetingOutcomeSchema.optional(),
 stageNote:z.string().trim().max(2000).optional(),
});
export type LeadUpdateInput = z.infer<typeof leadUpdateSchema>;
export const leadAssignSchema = z.strictObject({version:z.number().int().min(1),assignedToId:z.uuid().nullable()});
export const leadNoteSchema = z.strictObject({note:z.string().trim().min(1).max(2000)});
export const leadDeleteSchema = z.strictObject({version:z.number().int().positive()});
export const leadBulkDeleteSchema = z.strictObject({
 leads:z.array(z.strictObject({id:z.uuid(),version:z.number().int().positive()})).min(1).max(100)
  .refine(rows=>new Set(rows.map(row=>row.id)).size===rows.length,"Select each lead only once"),
});
export type LeadBulkDeleteInput = z.infer<typeof leadBulkDeleteSchema>;
export const leadDuplicateReviewSchema = z.strictObject({resolution:z.enum(["CONFIRMED","DISMISSED"])});
export const leadListQuerySchema = z.strictObject({
  cycle:leadCycleKeySchema.optional(),
  stage:leadStageSchema.optional(),
  temperature:leadTemperatureSchema.optional(),
  source:leadSourceSchema.optional(),
  sort:z.enum(["businessName","contactName","status","createdAt"]).optional(),
  direction:z.enum(["asc","desc"]).optional(),
  assignedToId:z.uuid().optional(),
  q:z.string().trim().max(100).optional(),
  cursor:z.uuid().optional(),
  limit:z.coerce.number().int().min(1).max(100).default(30),
});
export const leadImportSchema = z.strictObject({
  batchId:z.uuid(),
  rows:z.array(leadCreateSchema).min(1).max(50),
});
export type LeadListQuery = z.infer<typeof leadListQuerySchema>;

// Module 8 client profile, relationship and conversion contracts.
export const clientStatusSchema=z.enum(["ACTIVE","PAUSED","ARCHIVED","EXPIRED"]);
export const clientHealthSchema=z.enum(["UNASSESSED","HEALTHY","NEEDS_ATTENTION","AT_RISK"]);
export const clientOnboardingSchema=z.enum(["AGREEMENT","BRAND_ASSETS","ACCOUNT_ACCESS","STRATEGY","BILLING"]);
export const clientServiceStatusSchema=z.enum(["ACTIVE","PAUSED","ENDED"]);
const optionalClientUrl=z.union([z.url({protocol:/^https?$/}).max(500),z.literal("")]).optional();
const optionalClientEmail=z.union([z.email().max(255),z.literal("")]).optional();
export const clientCreateSchema=z.strictObject({
 businessName:z.string().trim().min(2).max(180),
 businessType:z.string().trim().max(120).optional(),businessSubtype:z.string().trim().max(120).optional(),phone:z.string().trim().max(40).optional(),
 email:optionalClientEmail,location:z.string().trim().max(240).optional(),
 websiteUrl:optionalClientUrl,instagramUrl:optionalClientUrl,facebookUrl:optionalClientUrl,
 notes:z.string().trim().max(2000).optional(),
});
export type ClientCreateInput=z.infer<typeof clientCreateSchema>;
const clientProfitShare=z.string().regex(/^(?:0|[1-9][0-9]{0,2})(?:[.][0-9]{1,4})?$/).refine(value=>Number(value)>0&&Number(value)<=100,"Profit share must be greater than 0 and at most 100 percent");
export const clientUpdateSchema=clientCreateSchema.partial().extend({
 version:z.number().int().min(1),status:clientStatusSchema.optional(),
 health:clientHealthSchema.optional(),managerId:z.uuid().nullable().optional(),onboarding:z.array(clientOnboardingSchema).max(5).optional(),
 contractStartOn:z.union([z.iso.date(),z.literal("")]).optional(),
 contractEndOn:z.union([z.iso.date(),z.literal("")]).optional(),
 monthlyFee:z.union([z.string().regex(/^(?:0|[1-9][0-9]{0,14})(?:[.][0-9]{1,4})?$/),z.literal("")]).optional(),
 profitSharePercent:clientProfitShare.nullable().optional(),
 monthlyAdBudget:z.union([z.string().regex(/^(?:0|[1-9][0-9]{0,14})(?:[.][0-9]{1,4})?$/),z.literal("")]).optional(),
}).strict().refine(x=>!x.contractStartOn||!x.contractEndOn||x.contractStartOn<=x.contractEndOn,
 {message:"Contract start must not exceed end date"}).refine(x=>!x.profitSharePercent||!x.monthlyFee,"Choose either a fixed service charge or profit share");
export type ClientUpdateInput=z.infer<typeof clientUpdateSchema>;
export const clientEndAgreementSchema=z.strictObject({
 version:z.number().int().min(1),endedOn:z.iso.date(),reason:z.string().trim().min(4).max(500),
});
export type ClientEndAgreementInput=z.infer<typeof clientEndAgreementSchema>;
export const clientRenewSchema=z.strictObject({
 version:z.number().int().min(1),startOn:z.iso.date(),endOn:z.iso.date(),previousServiceEndOn:z.iso.date().optional(),
 monthlyFee:z.string().regex(/^(?:0|[1-9][0-9]{0,14})(?:[.][0-9]{1,4})?$/).optional(),
 profitSharePercent:clientProfitShare.nullable().optional(),
 monthlyAdBudget:z.string().regex(/^(?:0|[1-9][0-9]{0,14})(?:[.][0-9]{1,4})?$/),
 reason:z.string().trim().min(4).max(500)
}).refine(x=>x.startOn<=x.endOn,"End date precedes start date").refine(x=>!x.previousServiceEndOn||x.previousServiceEndOn<x.startOn,"Previous service end must precede the renewal start").refine(x=>(x.monthlyFee!==undefined)!=(x.profitSharePercent!=null),"Choose either a fixed service charge or profit share");
export type ClientRenewInput=z.infer<typeof clientRenewSchema>;
export const clientListQuerySchema=z.strictObject({
 q:z.string().trim().max(100).optional(),status:clientStatusSchema.optional(),
 section:z.enum(["current","expired","all"]).optional(),
 workspace:z.literal("1").optional(),expiring:z.literal("1").optional(),health:clientHealthSchema.optional(),managerId:z.uuid().optional(),
 sort:z.enum(["businessName","businessType","location","status","contractEndOn"]).optional(),
 direction:z.enum(["asc","desc"]).optional(),
 cursor:z.uuid().optional(),limit:z.coerce.number().int().min(1).max(100).default(30),
});
export type ClientListQuery=z.infer<typeof clientListQuerySchema>;
export const clientContactSchema=z.strictObject({
 name:z.string().trim().min(2).max(160),role:z.string().trim().max(120).optional(),
 phone:z.string().trim().max(40).optional(),email:optionalClientEmail,
 isPrimary:z.boolean().default(false),
});
export type ClientContactInput=z.infer<typeof clientContactSchema>;
export const clientServiceSchema=z.strictObject({
 name:z.string().trim().min(2).max(120),description:z.string().trim().max(1000).optional(),
 status:clientServiceStatusSchema.default("ACTIVE"),
});
export type ClientServiceInput=z.infer<typeof clientServiceSchema>;
export const clientConvertSchema=z.strictObject({version:z.number().int().min(1)});

export const assetContentTypeSchema=z.enum(["image/jpeg","image/pjpeg","image/jfif","image/png","image/gif","image/webp","image/avif","image/bmp","image/tiff","image/heic","image/heif","video/mp4","video/quicktime","video/webm","application/pdf"]);
export const assetIntentSchema=z.strictObject({
 filename:z.string().trim().min(1).max(180).refine(name=>!name.includes("/")&&!name.includes("\\")&&[...name].every(ch=>ch.charCodeAt(0)>=32),"Invalid filename"),
 contentType:assetContentTypeSchema,
 bytes:z.number().int().positive().max(100_000_000),
 clientId:z.uuid().nullable().optional(),
});
export type AssetIntentInput=z.infer<typeof assetIntentSchema>;
export const assetConfirmSchema=z.strictObject({
 intentId:z.uuid(),assetId:z.string().trim().min(6).max(120),
 // The selected folder is verified and written atomically with the confirmed asset.
 folderId:z.uuid().nullable().optional(),
});
export const assetListSchema=z.strictObject({
 q:z.string().trim().max(100).optional(),
 clientId:z.uuid().optional(),
 status:z.enum(["ACTIVE","ARCHIVED"]).default("ACTIVE"),
 sort:z.enum(["name","date","size","type"]).default("date"),
 direction:z.enum(["asc","desc"]).default("desc"),
 cursor:z.uuid().optional(),
 limit:z.coerce.number().int().min(1).max(100).default(30),
});
export type AssetListQuery=z.infer<typeof assetListSchema>;
export const assetLinkSchema=z.strictObject({
 version:z.number().int().positive(),clientId:z.uuid().nullable(),
});
export const assetArchiveSchema=z.strictObject({version:z.number().int().positive()});

// Module 10: projects, project membership, milestones, deliverables and approval submissions.
export const projectStatusSchema=z.enum(["PLANNED","ACTIVE","ON_HOLD","COMPLETED","ARCHIVED"]);
export const projectMemberRoleSchema=z.enum(["MANAGER","CONTRIBUTOR","REVIEWER"]);
export const milestoneStatusSchema=z.enum(["OPEN","DONE"]);
export const deliverableStatusSchema=z.enum(["DRAFT","IN_REVIEW","CHANGES_REQUESTED","APPROVED"]);
const optionalProjectDate=z.union([z.iso.date(),z.literal("")]).optional();
export const projectCreateSchema=z.strictObject({
  clientId:z.uuid(),name:z.string().trim().min(2).max(180),
  description:z.string().trim().max(2000).optional(),
  startOn:optionalProjectDate,dueOn:optionalProjectDate,
  template:z.enum(["NONE","SOCIAL_MONTHLY","WEBSITE","SEO","PAID_ADS","VIDEO_SHOOTING"]).optional(),
  assigneeIds:z.array(z.uuid()).max(30).refine(ids=>new Set(ids).size===ids.length,"Duplicate project assignee").optional(),
}).refine(x=>!x.startOn||!x.dueOn||x.startOn<=x.dueOn,{message:"Start date must be on or before due date"});
export type ProjectCreateInput=z.infer<typeof projectCreateSchema>;
export const projectUpdateSchema=z.strictObject({
  version:z.number().int().positive(),name:z.string().trim().min(2).max(180).optional(),
  description:z.string().trim().max(2000).optional(),status:projectStatusSchema.optional(),
  startOn:optionalProjectDate,dueOn:optionalProjectDate,
});
export type ProjectUpdateInput=z.infer<typeof projectUpdateSchema>;
export const projectListSchema=z.strictObject({
  q:z.string().trim().max(100).optional(),status:projectStatusSchema.optional(),
  clientId:z.uuid().optional(),cursor:z.uuid().optional(),
  limit:z.coerce.number().int().min(1).max(100).default(30),
});
export type ProjectListInput=z.infer<typeof projectListSchema>;
export const projectMemberSchema=z.strictObject({
  userId:z.uuid(),role:projectMemberRoleSchema,
});
export type ProjectMemberInput=z.infer<typeof projectMemberSchema>;
export const projectMilestoneSchema=z.strictObject({
  title:z.string().trim().min(2).max(180),dueOn:optionalProjectDate,
});
export type ProjectMilestoneInput=z.infer<typeof projectMilestoneSchema>;
export const projectMilestoneUpdateSchema=z.strictObject({
  version:z.number().int().positive(),status:milestoneStatusSchema,
});
export const projectDeliverableSchema=z.strictObject({
  title:z.string().trim().min(2).max(180),
  description:z.string().trim().max(2000).optional(),
  milestoneId:z.uuid().nullable().optional(),
  assetId:z.uuid().nullable().optional(),
});
export type ProjectDeliverableInput=z.infer<typeof projectDeliverableSchema>;
export const projectDeliverableUpdateSchema=projectDeliverableSchema.partial().extend({
  version:z.number().int().positive(),
}).strict();
export type ProjectDeliverableUpdateInput=z.infer<typeof projectDeliverableUpdateSchema>;
export const projectDeliverableSubmitSchema=z.strictObject({version:z.number().int().positive()});

// Module 11: tasks and recurring schedules.
export const taskStatusSchema=z.enum(["TODO","IN_PROGRESS","BLOCKED","IN_REVIEW","DONE","CANCELLED"]);
export const taskPrioritySchema=z.enum(["LOW","MEDIUM","HIGH","URGENT"]);
export const taskFrequencySchema=z.enum(["DAILY","WEEKLY","MONTHLY"]);
const taskOptionalText=z.string().trim().max(2000).optional();
const taskOptionalTimestamp=z.iso.datetime({offset:true}).nullable().optional();
export const taskCreateSchema=z.strictObject({
 serviceId:z.uuid().nullable().optional(),
 title:z.string().trim().min(2).max(180),description:taskOptionalText,
 priority:taskPrioritySchema.default("MEDIUM"),dueAt:taskOptionalTimestamp,
 projectId:z.uuid().nullable().optional(),
 assigneeIds:z.array(z.uuid()).min(1).max(30).refine(x=>new Set(x).size===x.length,"Duplicate assignee"),
});
export type TaskCreateInput=z.infer<typeof taskCreateSchema>;
export const taskUpdateSchema=z.strictObject({
 version:z.number().int().positive(),
 title:z.string().trim().min(2).max(180).optional(),
 description:taskOptionalText,priority:taskPrioritySchema.optional(),
 dueAt:taskOptionalTimestamp,status:taskStatusSchema.optional(),
});
export type TaskUpdateInput=z.infer<typeof taskUpdateSchema>;
// A complete, atomic edit: administrators can change details, project and assignees
// without leaving partially saved state if another operation fails.
export const taskEditSchema=z.strictObject({
 serviceId:z.uuid().nullable().optional(),
 version:z.number().int().positive(),
 title:z.string().trim().min(2).max(180),
 description:z.string().trim().max(2000),
 priority:taskPrioritySchema,
 dueAt:z.iso.datetime({offset:true}),
 projectId:z.uuid().nullable(),
 assigneeIds:z.array(z.uuid()).min(1).max(30).refine(x=>new Set(x).size===x.length,"Duplicate assignee"),
});
export type TaskEditInput=z.infer<typeof taskEditSchema>;
export const taskDeleteSchema=z.strictObject({version:z.number().int().positive()});
export const taskAssigneesSchema=z.strictObject({
 version:z.number().int().positive(),
 assigneeIds:z.array(z.uuid()).min(1).max(30).refine(x=>new Set(x).size===x.length,"Duplicate assignee"),
});
export const taskListSchema=z.strictObject({
 serviceId:z.uuid().optional(),
 view:z.enum(["mine","team"]).default("mine"),
 status:z.enum(["TODO","IN_PROGRESS","BLOCKED","IN_REVIEW","DONE","CANCELLED","EXPIRED"]).optional(),projectId:z.uuid().optional(),
 q:z.string().trim().max(100).optional(),cursor:z.uuid().optional(),
 limit:z.coerce.number().int().min(1).max(100).default(30),
});
export type TaskListInput=z.infer<typeof taskListSchema>;
export const taskHistorySchema=z.strictObject({
 view:z.enum(["mine","team"]).default("mine"),
 q:z.string().trim().max(100).optional(),
 cursor:z.uuid().optional(),
 limit:z.coerce.number().int().min(1).max(100).default(20),
});
export type TaskHistoryInput=z.infer<typeof taskHistorySchema>;
export const taskChecklistCreateSchema=z.strictObject({label:z.string().trim().min(2).max(240)});
export const taskChecklistUpdateSchema=z.strictObject({completed:z.boolean()});
export const taskCommentSchema=z.strictObject({body:z.string().trim().min(1).max(2000)});
export const taskRecurrenceCreateSchema=z.strictObject({
 serviceId:z.uuid().nullable().optional(),
 title:z.string().trim().min(2).max(180),description:taskOptionalText,
 priority:taskPrioritySchema.default("MEDIUM"),
 projectId:z.uuid().nullable().optional(),
 assigneeIds:z.array(z.uuid()).min(1).max(30).refine(x=>new Set(x).size===x.length,"Duplicate assignee"),
 frequency:taskFrequencySchema,interval:z.number().int().min(1).max(12).default(1),
 timezone:z.string().trim().min(3).max(80),
 startAt:z.iso.datetime({offset:true}),dueOffsetDays:z.number().int().min(0).max(30).default(0),
});
export type TaskRecurrenceCreateInput=z.infer<typeof taskRecurrenceCreateSchema>;
export const taskRecurrenceUpdateSchema=z.strictObject({version:z.number().int().positive(),enabled:z.boolean()});

// Module 12: content calendar, immutable revision history and manual publish records.
export const contentPlatformSchema=z.enum(["INSTAGRAM","FACEBOOK","LINKEDIN","YOUTUBE","GOOGLE_BUSINESS","WEBSITE","OTHER"]);
export const contentFormatSchema=z.enum(["REEL","POST","STORY","CAROUSEL","VIDEO","BLOG","OTHER"]);
export const contentStatusSchema=z.enum(["IDEA","DRAFT","IN_REVIEW","CHANGES_REQUESTED","APPROVED","SCHEDULED","PUBLISHED","CANCELLED"]);
const contentAssetIds=z.array(z.uuid()).max(10).refine(x=>new Set(x).size===x.length,{message:"Duplicate asset"});
const contentHashtags=z.array(z.string().trim().regex(/^#[a-zA-Z0-9_]{1,50}$/)).max(30);
export const contentCreateSchema=z.strictObject({
  clientId:z.uuid(),projectId:z.uuid().nullable().optional(),ownerId:z.uuid().optional(),
  title:z.string().trim().min(2).max(180),caption:z.string().trim().max(10000).default(""),
  hashtags:contentHashtags.default([]),platform:contentPlatformSchema,format:contentFormatSchema,
  publishAt:z.iso.datetime({offset:true}).nullable().optional(),assetIds:contentAssetIds.default([]),
});
export type ContentCreateInput=z.infer<typeof contentCreateSchema>;
export const contentUpdateSchema=z.strictObject({
  version:z.number().int().positive(),
  title:z.string().trim().min(2).max(180).optional(),
  caption:z.string().trim().max(10000).optional(),
  hashtags:contentHashtags.optional(),platform:contentPlatformSchema.optional(),format:contentFormatSchema.optional(),
  publishAt:z.iso.datetime({offset:true}).nullable().optional(),
  projectId:z.uuid().nullable().optional(),ownerId:z.uuid().optional(),assetIds:contentAssetIds.optional(),
});
export type ContentUpdateInput=z.infer<typeof contentUpdateSchema>;
export const contentListQuerySchema=z.strictObject({
  clientId:z.uuid().optional(),ownerId:z.uuid().optional(),status:contentStatusSchema.optional(),
  platform:contentPlatformSchema.optional(),start:z.iso.datetime({offset:true}).optional(),
  end:z.iso.datetime({offset:true}).optional(),q:z.string().trim().max(100).optional(),
  limit:z.coerce.number().int().min(1).max(100).default(50),cursor:z.uuid().optional(),
}).refine(x=>!x.start||!x.end||x.start<x.end,{message:"Invalid date range"});
export type ContentListQuery=z.infer<typeof contentListQuerySchema>;
export const contentVersionSchema=z.strictObject({version:z.number().int().positive()});
export const contentPublishSchema=z.strictObject({
  version:z.number().int().positive(),publishedUrl:z.url().startsWith("https://").max(1000).nullable().optional(),
});

// Module 13: safe, exact-decimal invoice and payment contracts.
const invoiceMoney=z.string().regex(/^(?:0|[1-9][0-9]{0,13})(?:\.[0-9]{1,4})?$/);
const qty=z.string().regex(/^(?:0|[1-9][0-9]{0,8})(?:\.[0-9]{1,2})?$/);
export const invoiceLineSchema=z.strictObject({
 description:z.string().trim().min(2).max(500),quantity:qty,unitPrice:invoiceMoney,
 taxRate:z.string().regex(/^(?:0|[1-9][0-9]?|100)(?:\.[0-9]{1,2})?$/).default("0"),
});
export const invoiceDraftSchema=z.strictObject({
 clientId:z.uuid(),sellerName:z.string().trim().min(2).max(180),
 sellerAddress:z.string().trim().min(3).max(500),sellerTaxId:z.string().trim().max(40).optional(),
 buyerName:z.string().trim().min(2).max(180),buyerAddress:z.string().trim().max(500).optional(),
 dueOn:z.iso.date(),notes:z.string().trim().max(2000).optional(),
 lines:z.array(invoiceLineSchema).min(1).max(50),
});
export type InvoiceDraftInput=z.infer<typeof invoiceDraftSchema>;
export const invoiceEditSchema=invoiceDraftSchema.omit({clientId:true}).extend({version:z.number().int().positive()}).strict();
export type InvoiceEditInput=z.infer<typeof invoiceEditSchema>;
export const invoiceListSchema=z.strictObject({clientId:z.uuid().optional(),status:z.enum(["DRAFT","ISSUED","VOID"]).optional(),
 limit:z.coerce.number().int().min(1).max(100).default(50),cursor:z.uuid().optional()});
export type InvoiceListInput=z.infer<typeof invoiceListSchema>;
export const invoiceVersionSchema=z.strictObject({version:z.number().int().positive()});
export const paymentRecordSchema=z.strictObject({
 clientId:z.uuid(),categoryId:z.uuid(),amount:invoiceMoney,
 receivedOn:z.iso.date(),method:z.enum(["CASH","UPI","BANK_TRANSFER","CARD","OTHER"]),
 reference:z.string().trim().min(4).max(180),idempotencyKey:z.uuid(),
 allocations:z.array(z.strictObject({invoiceId:z.uuid(),amount:invoiceMoney})).min(1).max(30)
  .refine(x=>new Set(x.map(y=>y.invoiceId)).size===x.length,"Duplicate invoice allocation"),
});
export type PaymentRecordInput=z.infer<typeof paymentRecordSchema>;
export const billingScheduleSchema=invoiceDraftSchema.extend({
 frequency:z.enum(["MONTHLY","QUARTERLY","YEARLY"]),
 startAt:z.iso.datetime({offset:true}),dueAfterDays:z.number().int().min(0).max(90).default(14),
}).omit({dueOn:true}).strict();
export type BillingScheduleInput=z.infer<typeof billingScheduleSchema>;
export const billingToggleSchema=z.strictObject({version:z.number().int().positive(),enabled:z.boolean()});

// Module 14: exact-decimal client profitability and revenue recognition.
const profitAmount=z.string().regex(/^(?:0|[1-9][0-9]{0,13})(?:\.[0-9]{1,4})?$/);
export const profitabilityPeriodSchema=z.strictObject({
  from:z.iso.date(),to:z.iso.date(),clientId:z.uuid().optional(),
}).refine(v=>v.from<=v.to,{message:"Period end must not precede start"});
export type ProfitabilityPeriod=z.infer<typeof profitabilityPeriodSchema>;
export const costAllocationUpdateSchema=z.strictObject({
  version:z.number().int().nonnegative(),
  allocations:z.array(z.strictObject({
    clientId:z.uuid(),projectId:z.uuid().nullable().optional(),
    amount:profitAmount,note:z.string().trim().max(500).optional(),
  })).max(100).refine(a=>new Set(a.map(x=>x.clientId)).size===a.length,"Duplicate client attribution"),
});
export type CostAllocationUpdate=z.infer<typeof costAllocationUpdateSchema>;
export const revenueRecognitionCreateSchema=z.strictObject({
  invoiceId:z.uuid(),recognizedOn:z.iso.date(),amount:profitAmount,
  note:z.string().trim().min(4).max(500),idempotencyKey:z.uuid(),
});
export type RevenueRecognitionCreate=z.infer<typeof revenueRecognitionCreateSchema>;
export const revenueRecognitionReverseSchema=z.strictObject({
  recognizedOn:z.iso.date(),note:z.string().trim().min(4).max(500),
  idempotencyKey:z.uuid(),
});
export type RevenueRecognitionReverse=z.infer<typeof revenueRecognitionReverseSchema>;

// Module 15: controlled founder directories and versioned company configuration.
export const founderCreateSchema=z.strictObject({
 displayName:z.string().trim().min(2).max(160),
 title:z.string().trim().min(2).max(160),
 responsibilities:z.string().trim().min(4).max(4000),
 sortOrder:z.number().int().min(0).max(10000).default(0),
 userId:z.uuid().nullable().optional(),
});
export type FounderCreate=z.infer<typeof founderCreateSchema>;
export const founderUpdateSchema=founderCreateSchema.extend({
 version:z.number().int().positive(),isActive:z.boolean(),
}).strict();
export type FounderUpdate=z.infer<typeof founderUpdateSchema>;
export const companySettingsSchema=z.strictObject({
 version:z.number().int().positive(),
 name:z.string().trim().min(2).max(160),
 timezone:z.string().trim().min(1).max(80),
});
export type CompanySettingsUpdate=z.infer<typeof companySettingsSchema>;
export const billingSettingsSchema=z.strictObject({
 version:z.number().int().positive(),
 invoicePrefix:z.string().regex(/^[A-Z][A-Z0-9]{1,11}$/),
 defaultDueDays:z.number().int().min(0).max(365),
 paymentInstructions:z.string().trim().max(1000).nullable(),
});
export type BillingSettingsUpdate=z.infer<typeof billingSettingsSchema>;

// Module 16 search, reporting and notifications.
export const searchQuerySchema=z.strictObject({
 q:z.string().trim().min(2).max(100),
});
export const reportsPeriodSchema=z.strictObject({
 from:z.iso.date(),to:z.iso.date(),
}).refine(x=>x.from<=x.to,{message:"Invalid report period"});
export const notificationListSchema=z.strictObject({
 unread:z.enum(["true","false"]).optional(),
 limit:z.coerce.number().int().min(1).max(100).default(30),
});
