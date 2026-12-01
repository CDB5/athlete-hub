import {appFile} from './test_paths.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {stripTypeScriptTypes} from 'node:module';
import vm from 'node:vm';

const source=(await readFile(appFile('supabase/functions/username-login/index.ts'),'utf8'))
  .replace(/import \{ createClient \} from '[^']+';/,'');
let handler,limited=false,databaseFailure=false;const calls=[],authCalls=[];
const secret='sb_secret_synthetic_server_only';
const context={
  Deno:{env:{get:key=>({SUPABASE_URL:'https://synthetic.supabase.co',SUPABASE_SECRET_KEYS:JSON.stringify({default:secret})})[key]},serve:fn=>{handler=fn;}},
  createClient:(url,key)=>{
    assert.equal(key,secret);
    return {rpc:async(name,args)=>{
      calls.push([name,args]);
      if(databaseFailure)return {error:{message:'synthetic'},data:null};
      return {error:null,data:name==='consume_athlete_login'?!limited:args.login_username==='alice'?'alice@example.invalid':null};
    }};
  },
  fetch:async(url,options)=>{
    authCalls.push([url,options]);const body=JSON.parse(options.body);
    assert.equal(options.headers.apikey,secret);
    return body.email==='alice@example.invalid'&&body.password==='synthetic-password'?
      Response.json({access_token:'synthetic-access',refresh_token:'synthetic-refresh',user:{email:body.email}}):Response.json({error:'invalid_grant'},{status:400});
  },
  Request,Response,crypto:globalThis.crypto,TextEncoder,AbortSignal,Uint8Array,JSON,
};
vm.runInNewContext(stripTypeScriptTypes(source),context);
const request=(data,origin='https://cdb5.github.io',method='POST')=>new Request('https://synthetic.supabase.co/functions/v1/username-login',{
  method,headers:{origin,'Content-Type':'application/json','x-forwarded-for':'192.0.2.1'},
  ...(['POST','PUT'].includes(method)?{body:typeof data==='string'?data:JSON.stringify(data)}:{}),
});
assert.equal((await handler(request({},undefined,'OPTIONS'))).status,204);
assert.equal((await handler(request({},'https://untrusted.example'))).status,403);
assert.equal((await handler(request({},undefined,'GET'))).status,405);
assert.equal((await handler(request({username:'bad space',password:'test'}))).status,400);
assert.equal((await handler(request('x'.repeat(6001)))).status,400);
assert.equal(calls.length,0);
console.log('PASS username function checks origin, method and input before database access');
const success=await handler(request({username:'ALICE',password:'synthetic-password'}));
assert.equal(success.status,200);
assert.deepEqual(await success.json(),{access_token:'synthetic-access',refresh_token:'synthetic-refresh'});
assert.equal(success.headers.get('Cache-Control'),'no-store');
assert.equal(calls.filter(([name])=>name==='consume_athlete_login').length,2);
assert.ok(calls.filter(([name])=>name==='consume_athlete_login').every(([,args])=>/^[a-f0-9]{64}$/.test(args.bucket_key)));
assert.ok(!JSON.stringify(calls).includes('synthetic-password'));
console.log('PASS server-only email lookup verifies credentials through Auth and returns only session tokens');
const invalid=await handler(request({username:'alice',password:'wrong-password'}));
const unknown=await handler(request({username:'nobody',password:'wrong-password'}));
assert.equal(invalid.status,401);assert.equal(unknown.status,401);
assert.deepEqual(await invalid.json(),await unknown.json());
console.log('PASS invalid username and password receive the same error');
limited=true;const attempts=authCalls.length;
assert.equal((await handler(request({username:'alice',password:'synthetic-password'}))).status,429);
assert.equal(authCalls.length,attempts);
limited=false;databaseFailure=true;
assert.equal((await handler(request({username:'alice',password:'synthetic-password'}))).status,503);
assert.equal(authCalls.length,attempts);
console.log('PASS rate limits and unavailable database fail closed');
