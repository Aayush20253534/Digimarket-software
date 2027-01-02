import {describe,it,expect,vi} from "vitest";
import {decideTriage,explicitIntent,nextQuestion,sourceFromReply,sourceEvidence,triageEnabled} from "./triage";
describe("bounded WhatsApp triage",()=>{
 const env={GROQ_API_KEY:"test",WHATSAPP_TRIAGE_ENABLED:"true",VGRAPLE_TRIAGE_SECRET:"s".repeat(40)};
 it("requires explicit configuration and a long secret",()=>{expect(triageEnabled(env)).toBe(true);expect(triageEnabled({...env,VGRAPLE_TRIAGE_SECRET:"short"})).toBe(false);expect(triageEnabled({GROQ_API_KEY:"present"})).toBe(false)});
 it("does not confuse hiring a marketing agency for job ads with seeking a job",()=>{expect(explicitIntent("I want marketing for job ads")).toBe("ENQUIRY");expect(explicitIntent("Attached my CV")).toBe("NON_LEAD");expect(explicitIntent("Hi")).toBe("REVIEW")});
 it("classifies self-reported source without inventing ad attribution",()=>{expect(sourceFromReply("Instagram ad",true)).toBe("META_AD");expect(sourceFromReply("Instagram",true)).toBe("ORGANIC");expect(sourceFromReply("I want Meta ads",false)).toBe("UNKNOWN");expect(sourceEvidence("META_AD")).toContain("not verified")});
 it("never sends a CV, phone, or credential to Groq; greeting skips API",async()=>{
  const f=vi.fn();
  expect((await decideTriage("Hey","NONE","EN",env,f)).intent).toBe("REVIEW");
  expect((await decideTriage("Please see my email test@example.com","NONE","EN",env,f)).safeToAsk).toBe(false);
  expect((await decideTriage("Attached my CV","NONE","EN",env,f)).intent).toBe("NON_LEAD");
  expect((await decideTriage("job","AWAIT_INTENT","EN",env,f)).intent).toBe("NON_LEAD");
  expect((await decideTriage("website","AWAIT_INTENT","EN",env,f)).intent).toBe("ENQUIRY");
  expect(f).not.toHaveBeenCalled();
 });
 it("validates structured AI evidence and fails closed on fabricated or uncertain answers",async()=>{
  const reply=(content:unknown)=>vi.fn(async()=>new Response(JSON.stringify({choices:[{message:{content:JSON.stringify(content)}}]})));
  const text="Need someone to promote our new store";
  expect((await decideTriage(text,"AWAIT_INTENT","EN",env,reply({intent:"ENQUIRY",confidence:"CLEAR",evidence:"promote our new store",language:"EN"}))).intent).toBe("ENQUIRY");
  expect((await decideTriage(text,"NONE","EN",env,reply({intent:"NON_LEAD",confidence:"CLEAR",evidence:"CV attached",language:"EN"}))).intent).toBe("REVIEW");
  expect((await decideTriage(text,"NONE","EN",env,reply({intent:"NON_LEAD",confidence:"UNCERTAIN",evidence:"new store",language:"EN"}))).intent).toBe("REVIEW");
 });
 it("asks at most three clarification questions",()=>{expect(nextQuestion(0,"EN")).toBe("ASK_INTENT_EN");expect(nextQuestion(2,"HI")).toBe("ASK_DETAIL_HI");expect(nextQuestion(3,"EN")).toBe("HANDOFF")});
});
