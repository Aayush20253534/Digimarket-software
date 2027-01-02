import {workspaceReadCache} from "../cache/upstash";
import type { Express, Request, Response, NextFunction } from "express";
import { z } from "zod";
import { leadCreateSchema, leadUpdateSchema, leadAssignSchema, leadNoteSchema, leadDuplicateReviewSchema,
  leadListQuerySchema, meetingListQuerySchema, meetingConflictQuerySchema, meetingDiscoveryQuerySchema, meetingDiscoverySaveSchema, followUpListQuerySchema, leadCycleQuerySchema, leadImportSchema, leadDeleteSchema, leadBulkDeleteSchema } from "@digimarket/contracts";
import { AuthService, type Principal } from "../auth/service";
import { AuthError, unauthorized } from "../auth/errors";
import { LeadsService } from "./service";
function parse<T>(schema:z.ZodType<T>,value:unknown):T {
 const result=schema.safeParse(value);
 if(!result.success){
  const issue=result.error.issues[0];
  const field=issue?.path.map(String).join(".")||"request";
  throw new AuthError(422,"VALIDATION_ERROR",`Invalid lead fields: ${field}: ${issue?.message??"Invalid value"}`);
 }
 return result.data;
}
const id=z.uuid();
export function registerLeadRoutes(app:Express,auth:AuthService){
 const svc=new LeadsService(auth.database);
 const stageNoteBody=z.strictObject({note:z.string().trim().max(2000)});
 const authenticated=async(req:Request,res:Response,next:NextFunction)=>{
   try{
     const token=req.get("authorization");
     if(!token?.startsWith("Bearer "))throw unauthorized();
     res.locals.principal=await auth.authenticate(token.slice(7));
     next();
   }catch(e){next(e);}
 };
 const actor=(res:Response)=>res.locals.principal as Principal;
 const root="/api/v1/leads";
 app.get(root,authenticated,async(req,res)=>{
   res.set("Cache-Control","no-store");
   res.json({data:await svc.list(actor(res),parse(leadListQuerySchema,req.query))});
 });
 app.post(root,authenticated,async(req,res)=>{
   res.status(201).json({data:await svc.create(actor(res),parse(leadCreateSchema,req.body))});
 });
 const meetingsQuery=meetingListQuerySchema;
 app.get(root+"/meetings",authenticated,async(req,res)=>{
   res.set("Cache-Control","no-store");
   res.json({data:await svc.scheduledMeetings(actor(res),parse(meetingsQuery,req.query))});
 });
 app.get(root+"/meetings/history",authenticated,async(req,res)=>{
   res.set("Cache-Control","no-store");
   res.json({data:await svc.meetingHistory(actor(res),parse(meetingListQuerySchema,req.query))});
 });
 app.get(root+"/meetings/completed",authenticated,async(req,res)=>{
   res.set("Cache-Control","no-store");
   res.json({data:await svc.meetingHistory(actor(res),parse(meetingListQuerySchema,req.query),true)});
 });
 app.get(root+"/meetings/conflicts",authenticated,async(req,res)=>{
   res.set("Cache-Control","no-store");
   res.json({data:await svc.meetingConflicts(actor(res),parse(meetingConflictQuerySchema,req.query))});
 });
 const followUpsQuery=followUpListQuerySchema;
 app.get(root+"/follow-ups",authenticated,async(req,res)=>{
   res.set("Cache-Control","no-store");
   res.json({data:await svc.scheduledFollowUps(actor(res),parse(followUpsQuery,req.query))});
 });
 app.get(root+"/meetings/today",authenticated,async(req,res)=>{
   res.set("Cache-Control","no-store");
   const input=parse(z.strictObject({date:z.iso.date()}),req.query);
   res.json({data:await svc.meetingsOn(actor(res),input.date)});
 });
 app.get(root+"/follow-ups/today",authenticated,async(req,res)=>{
   res.set("Cache-Control","no-store");
   const input=parse(z.strictObject({date:z.iso.date()}),req.query);
   res.json({data:await svc.followUpsOn(actor(res),input.date)});
 });
 app.get(root+"/whatsapp-intake",authenticated,async(req,res)=>{
   const query=parse(z.strictObject({source:z.enum(["META_VERIFIED","META_PROBABLE","GOOGLE_PROBABLE","OTHER_UNKNOWN"]).optional(),resolution:z.enum(["PENDING","ACCEPTED","DISMISSED","EXISTING"]).optional(),intent:z.enum(["ENQUIRY","NON_LEAD","REVIEW"]).optional(),limit:z.coerce.number().int().min(1).max(100).default(30),offset:z.coerce.number().int().min(0).max(100000).default(0)}),req.query);
   res.set("Cache-Control","no-store");res.json({data:await svc.whatsappIntake(actor(res),query)});
 });
 app.post(root+"/whatsapp-intake",authenticated,async(req,res)=>{
   const body=parse(z.strictObject({id:z.uuid(),version:z.number().int().min(1),action:z.enum(["accept","dismiss"]),source:z.enum(["META_LEADS","GOOGLE_ADS","WHATSAPP_OTHER","REFERRAL","COLD_CALL","COLD_MESSAGE"]).optional()}),req.body);
   res.set("Cache-Control","no-store");res.json({data:await svc.reviewWhatsAppIntake(actor(res),body)});
 });
 app.get(root+"/metrics",authenticated,async(req,res)=>{
   res.set("Cache-Control","no-store");
   res.json({data:await svc.metrics(actor(res),parse(leadCycleQuerySchema,req.query).cycle)});
 });
 app.get(root+"/assignees",authenticated,async(_req,res)=>{
   res.set("Cache-Control","no-store");
   res.json({data:await svc.assignees(actor(res))});
 });
 app.get(root+"/duplicates",authenticated,async(_req,res)=>{
   res.set("Cache-Control","no-store");
   res.json({data:await svc.duplicates(actor(res))});
 });
 app.post(root+"/duplicates/:id/review",authenticated,async(req,res)=>{
   res.json({data:await svc.resolveDuplicate(actor(res),parse(id,req.params.id),
     parse(leadDuplicateReviewSchema,req.body).resolution)});
 });
 app.post(root+"/import",authenticated,async(req,res)=>{
   const input=parse(leadImportSchema,req.body);
   res.status(201).json({data:await svc.import(actor(res),input.batchId,input.rows)});
 });
 app.get(root+"/export",authenticated,async(req,res)=>{
   res.set("Cache-Control","no-store");
   res.json({data:await svc.export(actor(res),parse(leadCycleQuerySchema,req.query).cycle)});
 });
 app.post(root+"/bulk-delete",authenticated,async(req,res)=>{
   res.set("Cache-Control","no-store");
   res.json({data:await svc.bulkDelete(actor(res),parse(leadBulkDeleteSchema,req.body))});
 });
 app.delete(root+"/:id",authenticated,async(req,res)=>{
   res.set("Cache-Control","no-store");
   const {version}=parse(leadDeleteSchema,req.body);
   res.json({data:await svc.delete(actor(res),parse(id,req.params.id),version)});
 });
 app.get(root+"/:id",authenticated,async(req,res)=>{
   res.set("Cache-Control","no-store");
   res.json({data:await svc.detail(actor(res),parse(id,req.params.id))});
 });
 app.put(root+"/:id",authenticated,async(req,res)=>{
   const input=parse(leadUpdateSchema,req.body);
   const data=await svc.update(actor(res),parse(id,req.params.id),input);
   if(input.status==="APPROVED")await workspaceReadCache().invalidateOrganization(actor(res).organizationId);
   res.json({data});
 });
 app.get(root+"/:id/meeting-discovery",authenticated,async(req,res)=>{
   const {scheduledAt}=parse(meetingDiscoveryQuerySchema,req.query);
   res.set("Cache-Control","no-store");
   res.json({data:await svc.meetingDiscovery(actor(res),parse(id,req.params.id),scheduledAt)});
 });
 app.put(root+"/:id/meeting-discovery",authenticated,async(req,res)=>{
   res.set("Cache-Control","no-store");
   res.json({data:await svc.saveMeetingDiscovery(actor(res),parse(id,req.params.id),parse(meetingDiscoverySaveSchema,req.body))});
 });
 app.put(root+"/:id/assign",authenticated,async(req,res)=>{
   const input=parse(leadAssignSchema,req.body);
   res.json({data:await svc.assign(actor(res),parse(id,req.params.id),input.version,input.assignedToId)});
 });
 app.put(root+"/:id/stage-note",authenticated,async(req,res)=>{
   const {note}=parse(stageNoteBody,req.body);
   res.set("Cache-Control","no-store");
   res.json({data:await svc.saveStageNote(actor(res),parse(id,req.params.id),note)});
 });
 app.post(root+"/:id/notes",authenticated,async(req,res)=>{
   res.status(201).json({data:await svc.note(actor(res),parse(id,req.params.id),parse(leadNoteSchema,req.body).note)});
 });
}
