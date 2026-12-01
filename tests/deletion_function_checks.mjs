import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {stripTypeScriptTypes} from 'node:module';
import vm from 'node:vm';
import {appFile} from './test_paths.mjs';

const source=(await readFile(appFile('supabase/functions/delete-account/index.ts'),'utf8')).replace(/import \{ createClient \} from '[^']+';/,'');
const owner='11111111-1111-4111-8111-111111111111',other='22222222-2222-4222-8222-222222222222';
let handler,limited=false,unavailable=false,wrongIdentity=false,mfa=false;const deleted=[],limits=[],verifications=[];
const admin={rpc:async(name,args)=>{assert.equal(name,'consume_athlete_login');limits.push(args);return {data:!limited,error:unavailable?{}:null};},
  auth:{getUser:async token=>token==='bad'?{error:{}}:{data:{user:{id:owner,email:'synthetic@example.invalid',email_confirmed_at:'2026-12-01',factors:mfa?[{status:'verified'}]:[]}}},
    admin:{deleteUser:async(id,soft)=>{deleted.push([id,soft]);return {error:null};}}}};
let clients=0;
const context={Deno:{env:{get:key=>({SUPABASE_URL:'https://synthetic.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'server-secret'})[key]},serve:fn=>{handler=fn;}},
  createClient:(url,key)=>{assert.equal(url,'https://synthetic.supabase.co');assert.equal(key,'server-secret');return clients++===0?admin:{auth:{
    signInWithPassword:async body=>{verifications.push(body);return body.password==='correct-password'?{data:{user:{id:wrongIdentity?other:owner}}}:{error:{}};},signOut:async()=>({})}};},
  Request,Response,TextEncoder,crypto,atob,JSON};
vm.runInNewContext(stripTypeScriptTypes(source),context);
const send=(patch={},token='valid',origin='https://cdb5.github.io')=>handler(new Request('https://synthetic.supabase.co/functions/v1/delete-account',{method:'POST',headers:{origin,'content-type':'application/json',authorization:'Bearer '+token},body:JSON.stringify({confirmation:'VERWIJDER',password:'correct-password',...patch})}));
assert.equal((await send({},'valid','https://untrusted.invalid')).status,403);
assert.equal((await send({confirmation:'wrong'})).status,400);
assert.equal((await send({},'bad')).status,401);assert.equal(deleted.length,0);
assert.equal((await send({password:'incorrect-password'})).status,401);assert.equal(deleted.length,0);
wrongIdentity=true;assert.equal((await send()).status,401);assert.equal(deleted.length,0);wrongIdentity=false;
limited=true;assert.equal((await send()).status,429);limited=false;
unavailable=true;assert.equal((await send()).status,503);unavailable=false;assert.equal(deleted.length,0);
mfa=true;assert.equal((await send()).status,403);assert.equal(deleted.length,0);mfa=false;
const response=await send({userId:other});assert.equal(response.status,200);assert.deepEqual(await response.json(),{deleted:true});
assert.deepEqual(deleted,[[owner,false]]);assert(limits.some(row=>row.max_attempts===5));assert(limits.some(row=>row.max_attempts===100));
assert.equal(verifications.at(-1).email,'synthetic@example.invalid');
console.log('PASS deletion validates origin, confirmation, JWT, current password and same identity');
console.log('PASS deletion enforces user and IP limits and refuses a missing MFA step-up');
console.log('PASS deletion ignores client-supplied user IDs and hard-deletes only the authenticated user');
