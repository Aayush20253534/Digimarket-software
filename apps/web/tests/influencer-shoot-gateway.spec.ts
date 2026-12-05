import {expect,test} from "@playwright/test";

test("influencer shoot gateway forwards reads and cycle updates without bypassing authorization",async({request,baseURL})=>{
 const path="/api/v1/clients/00000000-0000-4000-8000-000000000001/influencer-shoot";
 // Anonymous requests must reach the API's authentication guard, not the
 // gateway's route-not-found fallback.
 expect((await request.get(path)).status()).toBe(401);
 expect((await request.put(path+"/2026-12-05",{headers:{Origin:new URL(baseURL!).origin},data:{videoCount:2,version:0}})).status()).toBe(401);
 expect((await request.post(path,{data:{videoCount:2}})).status()).toBe(404);
 expect((await request.get(path+"/2026-12-05")).status()).toBe(404);
 expect((await request.put(path+"/2026-13-05",{data:{videoCount:2,version:0}})).status()).toBe(404);
});
