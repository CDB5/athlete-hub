import {appFile} from './test_paths.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {existsSync} from 'node:fs';
const {PGlite}=await import(existsSync(new URL('./vendor/pglite/dist/index.js',import.meta.url))?'./vendor/pglite/dist/index.js':'@electric-sql/pglite');

const db=new PGlite();
const alice='11111111-1111-4111-8111-111111111111';
const bob='22222222-2222-4222-8222-222222222222';
const query=(sql,values=[])=>db.query(sql,values);
const one=async(sql,values=[])=>(await query(sql,values)).rows[0];
const pass=label=>console.log('PASS',label);
async function denied(sql,values=[]){
  await assert.rejects(()=>query(sql,values),error=>error.code==='42501');
}
async function asUser(id){
  await db.exec('reset role; set role authenticated;');
  await query("select set_config('request.jwt.claim.sub',$1,false)",[id]);
}
async function apply(changes){return (await one('select public.apply_athlete_changes($1::jsonb) as result',[JSON.stringify(changes)])).result;}
const change=(collection,id,value,baseVersion=null,scope='')=>({collection,id,scope,value,baseVersion,mutationId:randomUUID()});
try{
  await db.exec(`
    create role anon;create role authenticated;create role service_role bypassrls;
    create schema auth;
    create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    grant usage on schema auth to authenticated,anon;
    grant execute on function auth.uid() to authenticated,anon;
  `);
  await db.exec(await readFile(appFile('supabase/migrations/202611270001_accounts.sql'),'utf8'));
  pass('migration executes on PostgreSQL');
  await query("insert into auth.users values($1,'alice@example.invalid','{\"username\":\"Alice\"}'),($2,'bob@example.invalid','{\"username\":\"bob\"}')",[alice,bob]);
  assert.equal((await one('select username from profiles where id=$1',[alice])).username,'alice');
  await assert.rejects(()=>query("insert into auth.users values($1,'duplicate@example.invalid','{\"username\":\"ALICE\"}')",[randomUUID()]));
  pass('signup creates a unique case-insensitive username');
  await db.exec('set role anon');
  await denied('select * from athlete_records');
  await denied('select apply_athlete_changes($1::jsonb)',['[]']);
  await denied("select athlete_login_email('alice')");
  pass('anonymous clients cannot read records, write, or resolve usernames to emails');
  await asUser(alice);
  assert.equal((await query('select * from profiles')).rows.length,1);
  await denied("select athlete_login_email('bob')");
  await denied('select * from athlete_login_limits');
  const product=change('product','skyr',{name:'Skyr',brand:'Test',kcal:60,p:10});
  const saved=(await apply([product]))[0].record;
  assert.equal(saved.user_id,alice);
  assert.equal((await apply([product]))[0].record.version,saved.version);
  pass('per-record writes bind ownership to auth.uid and retries are idempotent');
  await asUser(bob);
  assert.equal((await query('select * from athlete_records')).rows.length,0);
  assert.equal((await query('select * from my_products')).rows.length,0);
  await assert.rejects(()=>query('insert into athlete_records(user_id,collection,scope,id,value,mutation_id) values($1,$2,$3,$4,$5,$6)',[alice,'product','','foreign','{}',randomUUID()]),error=>error.code==='42501');
  await apply([change('product','skyr',{name:'Bobs product',kcal:90,p:7})]);
  assert.equal((await one('select name from my_products')).name,'Bobs product');
  pass('another account cannot read or write the first account, including through SQL views');
  await asUser(alice);
  const updated=(await apply([change('product','skyr',{name:'Nieuw',kcal:70,p:11},saved.version)]))[0].record;
  const conflict=(await apply([change('product','skyr',{name:'Oude offline wijziging'},saved.version)]))[0];
  assert.equal(conflict.status,'conflict');
  assert.equal(conflict.record.version,updated.version);
  assert.equal((await one('select name from my_products')).name,'Nieuw');
  pass('a stale device cannot silently overwrite a newer record');
  const removed=(await apply([{...change('product','skyr',null,updated.version),deleted:true}]))[0].record;
  assert.equal(removed.deleted,true);
  assert.equal((await query('select * from my_products')).rows.length,0);
  const staleRestore=(await apply([change('product','skyr',{name:'Onbedoeld teruggezet'},updated.version)]))[0];
  assert.equal(staleRestore.status,'conflict');
  assert.equal(staleRestore.record.deleted,true);
  await apply([change('product','skyr',{name:'Bewust teruggezet',kcal:70,p:11},removed.version)]);
  pass('deleted records stay deleted on stale devices until explicitly resolved');
  const meal=change('meal','lunch',{name:'Skyr',amount:250,basis:100,kcal:60,p:10},null,'2026-11-30');
  await apply([meal]);
  assert.equal(Number((await one('select sum(kcal) as total from my_meals')).total),150);
  assert.equal(Number((await one('select sum(protein) as total from my_meals')).total),25);
  await assert.rejects(()=>apply([change('product','rollback',{name:'Rol terug'}),change('invalid','bad',{})]));
  assert.equal((await query("select * from athlete_records where id='rollback'")).rows.length,0);
  pass('SQL nutrition calculations agree and invalid batches roll back atomically');
  await denied('delete from athlete_records');
  await db.exec('reset role;set role service_role');
  assert.equal((await one("select athlete_login_email('ALICE') as email")).email,'alice@example.invalid');
  const bucket='a'.repeat(64);
  assert.equal((await one('select consume_athlete_login($1,2) as allowed',[bucket])).allowed,true);
  assert.equal((await one('select consume_athlete_login($1,2) as allowed',[bucket])).allowed,true);
  assert.equal((await one('select consume_athlete_login($1,2) as allowed',[bucket])).allowed,false);
  pass('username lookup and attempt limiting are restricted to server credentials');
  await db.exec('reset role');
  const deletedAccountId='33333333-3333-4333-8333-333333333333';
  await query('insert into auth.users(id,email,raw_user_meta_data) values($1,$2,$3)',[deletedAccountId,'deletedAccountId@example.invalid',JSON.stringify({username:'deletedAccountIduser'})]);
  await asUser(deletedAccountId);await apply([change('product','delete-with-account',{name:'Account cascade'})]);
  await db.exec('reset role');await query('delete from auth.users where id=$1',[deletedAccountId]);
  assert.equal((await query('select * from public.athlete_records where user_id=$1',[deletedAccountId])).rows.length,0);
  assert.equal((await query('select * from public.profiles where id=$1',[deletedAccountId])).rows.length,0);
  pass('removing an auth user cascades to app records and username profile');
}finally{await db.close();}
