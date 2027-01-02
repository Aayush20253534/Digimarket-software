import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { inboundVGraplePhone, inboundVGrapleSignal, outboundVGrapleSignal, validVGrapleSignature } from "./webhook";

const nowSeconds = 1_800_000_000;
const secret = "whsec_" + "s".repeat(40);
const inbound = {
  id: "evt_123", type: "message.received", created: nowSeconds,
  data: {
    message: { id: "msg_123", direction: "inbound", channel: "whatsapp",
      wa_timestamp: new Date(nowSeconds * 1000).toISOString(), body: "sensitive: never store" },
    contact: { id: "con_123", phone: "+91 98765 43210" },
    conversation_id: "conv_123",
  },
};

describe("VGraple signed inbound WhatsApp lead webhook", () => {
  it("verifies exact raw bytes with legacy X-Signature-256, rejecting tampering", () => {
    const raw = Buffer.from(JSON.stringify(inbound));
    const header = "sha256=" + createHmac("sha256", secret).update(raw).digest("hex");
    expect(validVGrapleSignature(raw, header, undefined, secret)).toBe(true);
    expect(validVGrapleSignature(Buffer.from("{}"), header, undefined, secret)).toBe(false);
    expect(validVGrapleSignature(raw, "sha256=0", undefined, secret)).toBe(false);
    expect(validVGrapleSignature(raw, undefined, undefined, secret)).toBe(false);
    expect(validVGrapleSignature(raw, header, undefined, "wrong-secret")).toBe(false);
  });
  it("prefers the timestamped signature and rejects stale or forged signatures", () => {
    const raw = Buffer.from(JSON.stringify(inbound));
    const digest = (t: number) => createHmac("sha256", secret)
      .update(String(t)).update(".").update(raw).digest("hex");
    const recent = "t=" + nowSeconds + ",v1=" + digest(nowSeconds);
    const old = "t=" + (nowSeconds - 301) + ",v1=" + digest(nowSeconds - 301);
    expect(validVGrapleSignature(raw, undefined, recent, secret, nowSeconds)).toBe(true);
    expect(validVGrapleSignature(raw, undefined, old, secret, nowSeconds)).toBe(false);
    expect(validVGrapleSignature(raw, undefined, "t=invalid,v1=bad", secret, nowSeconds)).toBe(false);
    const legacy = "sha256=" + createHmac("sha256", secret).update(raw).digest("hex");
    expect(validVGrapleSignature(raw, legacy, old, secret, nowSeconds)).toBe(false);
  });
  it("extracts only the sender phone, never message contents", () => {
    expect(inboundVGraplePhone(inbound, nowSeconds)).toBe("+919876543210");
  });
  it("ignores test deliveries, outbound messages and non-WhatsApp channels", () => {
    expect(inboundVGraplePhone({ ...inbound, _test: true }, nowSeconds)).toBeNull();
    expect(inboundVGraplePhone({ ...inbound, data: { ...inbound.data, _test: true } }, nowSeconds)).toBeNull();
    expect(inboundVGraplePhone({ ...inbound, type: "contact.created" }, nowSeconds)).toBeNull();
    expect(inboundVGraplePhone({ ...inbound, data: { ...inbound.data, message: {
      ...inbound.data.message, direction: "outbound" } } }, nowSeconds)).toBeNull();
    expect(inboundVGraplePhone({ ...inbound, data: { ...inbound.data, message: {
      ...inbound.data.message, channel: "instagram" } } }, nowSeconds)).toBeNull();
  });
  it("rejects groups, malformed sender numbers, and old imported chat history", () => {
    expect(inboundVGraplePhone({ ...inbound, data: { ...inbound.data, message: {
      ...inbound.data.message, group_id: "group-42" } } }, nowSeconds)).toBeNull();
    expect(inboundVGraplePhone({ ...inbound, data: { ...inbound.data,
      contact: { phone: "120363000@g.us" } } }, nowSeconds)).toBeNull();
    expect(inboundVGraplePhone({ ...inbound, created: nowSeconds - 7_200 }, nowSeconds)).toBeNull();
    expect(inboundVGraplePhone({ ...inbound, data: { ...inbound.data, message: {
      ...inbound.data.message, wa_timestamp: new Date((nowSeconds - 7_200) * 1000).toISOString() } } }, nowSeconds)).toBeNull();
  });
});

describe("VGraple classified intake signal",()=>{
 it("extracts message text and stable provider event ID",()=>{
 const event={...inbound,data:{...inbound.data,message:{...inbound.data.message,type:"text",wa_message_id:"wamid.abc",body:"Can I book a consultation?"}}};
 expect(inboundVGrapleSignal(event,nowSeconds)).toMatchObject({phone:"+919876543210",eventId:"wa:wamid.abc",text:"Can I book a consultation?"});
 expect(inboundVGrapleSignal({...event,data:{...event.data,message:{...event.data.message,body:"AWMetaQATest0101"}}},nowSeconds)).toBeNull();
 expect(inboundVGrapleSignal({...event,data:{...event.data,message:{...event.data.message,is_forwarded:true}}},nowSeconds)).toBeNull();
 });
 it("accepts only documented signed CTWA lead evidence with ad ID",()=>{
 const lead={id:"lead_1",phone:"+919876543210",source:"ctwa_ad",ad_id:"12345",campaign_id:"67890"};
 const event={id:"evt_1",type:"lead.created",created:nowSeconds,data:{lead}};
 expect(inboundVGrapleSignal(event,nowSeconds)).toMatchObject({verifiedMeta:true,adId:"12345",campaignId:"67890"});
 expect(inboundVGrapleSignal({...event,data:{lead:{...lead,source:"manual"}}},nowSeconds)).toBeNull();
 expect(inboundVGrapleSignal({...event,data:{lead:{...lead,ad_id:null}}},nowSeconds)).toBeNull();
 expect(inboundVGrapleSignal({...event,_test:true},nowSeconds)).toBeNull();
 });
});

describe("VGraple outbound review signal",()=>{
 const outbound={...inbound,type:"message.sent",data:{...inbound.data,message:{...inbound.data.message,direction:"outbound",status:"sent",type:"text",body:"Hi, I saw your Instagram ad; looking for a job",wa_message_id:"wamid.outbound"}}};
 it("captures the recipient of a sent WhatsApp message without storing its text or inferring ad intent",()=>{
  expect(inboundVGrapleSignal(outbound,nowSeconds)).toBeNull();
  expect(outboundVGrapleSignal(outbound,nowSeconds)).toEqual({phone:"+919876543210",eventId:"wa:wamid.outbound",occurredAt:new Date(nowSeconds*1000),outbound:true});
 });
 it("ignores failures, wrong direction/channel, tests, historical imports and groups",()=>{
  const change=(fields:Record<string,unknown>)=>({...outbound,data:{...outbound.data,message:{...outbound.data.message,...fields}}});
  expect(outboundVGrapleSignal(change({status:"failed"}),nowSeconds)).toBeNull();
  expect(outboundVGrapleSignal(change({error:{code:123}}),nowSeconds)).toBeNull();
  expect(outboundVGrapleSignal(change({direction:"inbound"}),nowSeconds)).toBeNull();
  expect(outboundVGrapleSignal(change({channel:"instagram"}),nowSeconds)).toBeNull();
  expect(outboundVGrapleSignal(change({group_id:"group42"}),nowSeconds)).toBeNull();
  expect(outboundVGrapleSignal(change({body:"AWMetaQATest0101"}),nowSeconds)).toBeNull();
  expect(outboundVGrapleSignal(change({wa_timestamp:new Date((nowSeconds-7200)*1000).toISOString()}),nowSeconds)).toBeNull();
  expect(outboundVGrapleSignal({...outbound,_test:true},nowSeconds)).toBeNull();
 });
});
