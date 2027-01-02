import { createHmac, timingSafeEqual } from "node:crypto";
import express, { type Express } from "express";
import type { AuthService } from "../auth/service";
import { LeadsService } from "../leads/service";
import {triageEnabled} from "../whatsapp/triage";
import { isTestMessage, type WhatsAppSignal } from "../whatsapp/classification";

// VGraple signs the ORIGINAL JSON bytes. This route must run before express.json().
export function validVGrapleSignature(
  raw: Buffer, legacyHeader: string | undefined, signedHeader: string | undefined,
  secret: string, nowSeconds = Math.floor(Date.now() / 1000),
): boolean {
  if (!secret.startsWith("whsec_") || secret.length < 24) return false;
  if (signedHeader) {
    const match = /^t=(\d{9,12}),\s*v1=([0-9a-f]{64})$/i.exec(signedHeader);
    if (!match) return false;
    const timestamp = Number(match[1]);
    if (!Number.isSafeInteger(timestamp) || Math.abs(nowSeconds - timestamp) > 300) return false;
    const expected = createHmac("sha256", secret).update(match[1]).update(".").update(raw).digest();
    const received = Buffer.from(match[2], "hex");
    return received.length === expected.length && timingSafeEqual(received, expected);
  }
  // Backward-compatible signature documented by VGraple for older deliveries.
  if (!/^sha256=[0-9a-f]{64}$/i.test(legacyHeader ?? "")) return false;
  const expected = createHmac("sha256", secret).update(raw).digest();
  const received = Buffer.from(legacyHeader!.slice(7), "hex");
  return received.length === expected.length && timingSafeEqual(received, expected);
}

type ObjectMap = Record<string, unknown>;
const object = (value: unknown): ObjectMap | null =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? value as ObjectMap : null;

function vgrapleMessagePhone(event: unknown, direction: "inbound"|"outbound", nowSeconds: number): string | null {
  const envelope = object(event);
  if (!envelope || envelope.type !== (direction==="inbound"?"message.received":"message.sent") || envelope._test === true) return null;
  const data = object(envelope.data);
  if (!data || data._test === true || !Number.isSafeInteger(envelope.created) ||
    Math.abs(nowSeconds - (envelope.created as number)) > 3600) return null;
  const message = object(data.message), contact = object(data.contact);
  if (!message || !contact || message.direction !== direction || message.channel !== "whatsapp") return null;

  // Never add group chats, broadcast messages, forwarded participant identifiers or tests.
  for (const source of [data, message]) {
    if (source.group_id != null || source.groupId != null || source.participant != null ||
      source.participants != null || source.chat_type === "group" ||
      source.conversation_type === "group" || source.recipient_type === "group") return null;
    for (const key of ["chat_id", "remoteJid", "from", "to"]) {
      const value = source[key];
      if (typeof value === "string" && (/@g\.us$/i.test(value) || /@broadcast$/i.test(value))) return null;
    }
  }

  // Ignore history imports or old synced messages, even if their event envelope was just created.
  for (const field of [message.wa_timestamp, message.created_at]) {
    if (field == null) continue;
    if (typeof field !== "string") return null;
    const timestamp = Date.parse(field);
    if (!Number.isFinite(timestamp) || Math.abs(nowSeconds * 1000 - timestamp) > 3600_000) return null;
  }

  const rawPhone = contact.phone;
  if (typeof rawPhone !== "string" || !/^\+?[0-9][0-9\s().-]{5,24}$/.test(rawPhone.trim())) return null;
  const digits = rawPhone.replace(/\D/g, "");
  return digits.length >= 7 && digits.length <= 15 ? "+" + digits : null;
}

export function inboundVGraplePhone(event:unknown,nowSeconds=Math.floor(Date.now()/1000)):string|null{
 return vgrapleMessagePhone(event,"inbound",nowSeconds);
}

const safeId=(value:unknown)=>typeof value==="string"&&/^[a-zA-Z0-9_.:-]{1,100}$/.test(value)?value:undefined;
export function inboundVGrapleSignal(event:unknown,nowSeconds=Math.floor(Date.now()/1000)):WhatsAppSignal|null{
 const envelope=object(event),data=object(envelope?.data);
 if(!envelope||!data||envelope._test===true||data._test===true||!Number.isSafeInteger(envelope.created)||Math.abs(nowSeconds-(envelope.created as number))>3600)return null;
 const envelopeId=safeId(envelope.id);
 if(!envelopeId)return null;
 if(envelope.type==="lead.created"){
  const lead=object(data.lead);
  // The event itself is signed. Only CTWA-derived leads with an actual ad ID
  // are proof of paid Meta attribution; manual, test, web and form sources aren't.
  if(!lead||lead.source!=="ctwa_ad"||!safeId(lead.ad_id)||typeof lead.phone!=="string"||!/^\+?[0-9][0-9\s().-]{5,24}$/.test(lead.phone.trim()))return null;
  const digits=lead.phone.replace(/\D/g,"");
  if(digits.length<7||digits.length>15)return null;
  return {phone:"+"+digits,eventId:"vgraple:"+envelopeId,occurredAt:new Date((envelope.created as number)*1000),verifiedMeta:true,adId:safeId(lead.ad_id),campaignId:safeId(lead.campaign_id),evidence:"Signed VGraple Click-to-Message lead"};
 }
 const phone=inboundVGraplePhone(event,nowSeconds),message=object(data.message);
 if(!phone||!message||message.is_forwarded===true)return null;
 const media=object(message.media);
 // Inspect only explicit textual document caption/filename, never fetch its file.
 const caption=message.type==="document"&&typeof media?.caption==="string"?media.caption.slice(0,3000):undefined;
 const filename=message.type==="document"&&typeof message.body==="string"&&/\b(?:cv|resume|curriculum[ _-]?vitae)\b[^\n]{0,100}\.(?:pdf|docx?)$/i.test(message.body.trim())?"Attached my CV":undefined;
 const body=message.type==="text"&&typeof message.body==="string"?message.body.slice(0,3000):caption&&/^(?:cv|resume|curriculum vitae)$/i.test(caption.trim())?"Attached my CV":caption||filename;
 if(body&&isTestMessage(body))return null;
 const wamid=typeof message.wa_message_id==="string"&&message.wa_message_id.length<=512?message.wa_message_id:undefined;
 return {phone,eventId:wamid?"wa:"+wamid:"vgraple:"+envelopeId,occurredAt:new Date((envelope.created as number)*1000),text:body,triageEligible:message.type==="text"||!!caption||!!filename};
}

// Outbound messages identify the recipient only. Never classify the agency's own
// words as a customer's intent or retain outbound content.
export function outboundVGrapleSignal(event:unknown,nowSeconds=Math.floor(Date.now()/1000)):WhatsAppSignal|null{
 const phone=vgrapleMessagePhone(event,"outbound",nowSeconds);
 const envelope=object(event),data=object(envelope?.data),message=object(data?.message);
 const envelopeId=safeId(envelope?.id);
 if(!phone||!envelope||!envelopeId||!message||!["sent","delivered","read"].includes(String(message.status))||message.error!=null||message.is_forwarded===true)return null;
 if(typeof message.body==="string"&&isTestMessage(message.body))return null;
 const wamid=typeof message.wa_message_id==="string"&&message.wa_message_id.length<=512?message.wa_message_id:undefined;
 return {phone,eventId:wamid?"wa:"+wamid:"vgraple:"+envelopeId,occurredAt:new Date((envelope.created as number)*1000),outbound:true};
}

export function configuredVGraple() {
  const secret = process.env.VGRAPLE_WEBHOOK_SECRET ?? "";
  const organizationId = process.env.VGRAPLE_ORGANIZATION_ID ?? process.env.WHATSAPP_ORGANIZATION_ID ?? "";
  const createdById = process.env.VGRAPLE_CREATED_BY_USER_ID ?? process.env.WHATSAPP_CREATED_BY_USER_ID ?? "";
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!secret.startsWith("whsec_") || secret.length < 24 ||
    !uuid.test(organizationId) || !uuid.test(createdById)) return null;
  return { secret, organizationId, createdById };
}

export function registerVGrapleWebhook(app: Express, auth: AuthService) {
  const leads = new LeadsService(auth.database);
  const path = "/api/v1/integrations/vgraple/webhook";
  app.post("/api/v1/integrations/vgraple/triage",express.json({limit:"16kb"}),async(req,res)=>{
    res.set("Cache-Control","no-store");
    const config=configuredVGraple(),secret=process.env.VGRAPLE_TRIAGE_SECRET??"";
    const body=object(req.body);
    const candidate=typeof body?.triage_secret==="string"?body.triage_secret:"";
    if(!config||!triageEnabled()||Buffer.byteLength(candidate)!==Buffer.byteLength(secret)||!timingSafeEqual(Buffer.from(candidate),Buffer.from(secret)))return res.status(404).type("text/plain").send("SILENT");
    const phone=typeof body?.triage_phone==="string"?body.triage_phone:"";
    const message=typeof body?.__last_user_msg==="string"?body.__last_user_msg:"";
    if(!/^\+?[0-9][0-9\s().-]{5,24}$/.test(phone)||!message.trim()||message.length>3000)return res.type("text/plain").send("SILENT");
    // Provider flow can race the signed inbound webhook. Only act on matching
    // recorded evidence, and wait briefly for the signed delivery if necessary.
    const decision=await leads.triageFlowDecision(config.organizationId,config.createdById,phone,message,secret);
    return res.type("text/plain").send(decision);
  });
  app.post(path, express.raw({ type: "application/json", limit: "128kb" }), async (req, res) => {
    res.set("Cache-Control", "no-store");
    const config = configuredVGraple();
    if (!config) return res.status(503).json({
      error: { code: "VGRAPLE_UNCONFIGURED", message: "VGraple webhook is not configured" },
    });
    if (!Buffer.isBuffer(req.body) ||
      !validVGrapleSignature(req.body, req.get("x-signature-256"), req.get("x-webhook-signature"), config.secret)) {
      return res.status(401).json({
        error: { code: "WEBHOOK_UNAUTHORIZED", message: "Invalid webhook signature" },
      });
    }
    let event: unknown;
    try { event = JSON.parse(req.body.toString("utf8")); }
    catch { return res.status(400).json({ error: { code: "INVALID_PAYLOAD", message: "Invalid JSON" } }); }
    const signal = inboundVGrapleSignal(event)??outboundVGrapleSignal(event);
    const result = signal?await leads.ingestClassifiedWhatsApp(config.organizationId,config.createdById,signal):null;
    // Also acknowledge valid test or irrelevant events without creating any leads.
    return res.status(200).json({ data: { received: true, processed: result?.processed ? 1 : 0 } });
  });
}
