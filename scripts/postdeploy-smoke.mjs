// Safe, unauthenticated post-deploy checks. No user credentials, tokens, or test writes.
const required=name=>{const value=process.env[name];if(!value)throw Error("Missing "+name);return value;};
function origin(envName){
 const uri=new URL(required(envName));
 if(uri.protocol!=="https:"||uri.pathname!=="/"||uri.search||uri.hash)
  throw Error(envName+" must be a plain HTTPS origin");
 return uri.origin;
}
async function check(url,condition,name){
 const res=await fetch(url,{signal:AbortSignal.timeout(12000),cache:"no-store",
  headers:{accept:"application/json"}});
 const contentType=res.headers.get("content-type")??"";
 const body=contentType.includes("json")?await res.json():await res.text();
 if(!condition(res,body))throw Error("FAILED "+name+" status="+res.status);
 console.info("PASS "+name+" status="+res.status);
}
const api=origin("PROD_API_ORIGIN"),web=origin("PROD_WEB_ORIGIN");
await check(api+"/api/v1/health",(r,b)=>r.ok&&b?.data?.status==="ok","API process health");
await check(api+"/api/v1/ready",(r,b)=>r.ok&&b?.data?.database==="ok","Live database readiness");
await check(api+"/api/v1/me",r=>r.status===401,"Auth gate rejects anonymous access");
await check(api+"/api/v1/notes",r=>r.status===401,"Notes route deployed and rejects anonymous access");
await check(api+"/api/v1/finance/cycle-balance?view=mine&from=2026-11-22&to=2026-12-21",r=>r.status===401,"Backend cycle-balance route exists and requires authorization");
await check(api+"/api/v1/finance/client-ad-spend/mine?from=2026-11-22&to=2026-12-21",r=>r.status===401,"Backend personal client ad spend exists and requires authorization");
await check(api+"/api/v1/finance/internal-settlements/all?from=2026-11-22&to=2026-12-21",r=>r.status===401,"Backend all-founder settlement register exists and requires authorization");
await check(api+"/api/v1/ops/health",r=>r.status===404,"Operational stats are private");
await check(web+"/",(r,b)=>r.ok&&typeof b==="string"&&b.includes("AmplifyWorld Workspace"),
 "Website responds");
await check(web+"/api/v1/me",r=>r.status===401,"Frontend BFF rejects anonymous requests");
await check(web+"/api/v1/notes",r=>r.status===401,"Frontend Notes proxy matches backend deployment");
await check(web+"/api/v1/finance/cycle-balance?view=mine&from=2026-11-22&to=2026-12-21",r=>r.status===401,"Frontend Finance balance proxy matches backend deployment");
await check(web+"/api/v1/finance/client-ad-spend/mine?from=2026-11-22&to=2026-12-21",r=>r.status===401,"Frontend personal client ad proxy matches backend");
await check(web+"/api/v1/finance/internal-settlements/all?from=2026-11-22&to=2026-12-21",r=>r.status===401,"Frontend all-founder settlements proxy matches backend");
const personalTestId="00000000-0000-4000-8000-000000000001";
for(const path of ["accounts",personalTestId+"/summary",personalTestId+"/activity",personalTestId+"/activity/export"]){
  await check(api+"/api/v1/finance/personal-entries/"+path,r=>r.status===401,"Backend personal entries authorization: "+path);
  await check(web+"/api/v1/finance/personal-entries/"+path,r=>r.status===401,"Frontend personal entries gateway: "+path);
}
console.info("Production anonymous smoke passed. Authenticated journeys and worker state require protected operational checks.");
