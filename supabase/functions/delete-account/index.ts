import { createClient } from 'npm:@supabase/supabase-js@2.119.2';

const url=Deno.env.get('SUPABASE_URL')!;
const secret=Deno.env.get('ATHLETE_SECRET_KEY')||JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS')||'{}')['default']||Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const origins=(Deno.env.get('ALLOWED_ORIGINS')||'https://cdb5.github.io').split(',').map(value=>value.trim());
const options={auth:{persistSession:false,autoRefreshToken:false}};
const admin=createClient(url,secret,options);
const hash=async(text:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text)))).map(value=>value.toString(16).padStart(2,'0')).join('');

Deno.serve(async request=>{
  const origin=request.headers.get('origin')||'';
  const headers={'Access-Control-Allow-Origin':origins.includes(origin)?origin:origins[0],
    'Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info','Access-Control-Allow-Methods':'POST, OPTIONS',
    'Vary':'Origin','Content-Type':'application/json','Cache-Control':'no-store'};
  const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers});
  if(origin&&!origins.includes(origin))return reply({error:'Dit webadres is niet toegestaan.'},403);
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers});
  if(request.method!=='POST')return reply({error:'Gebruik POST.'},405);
  if(!request.headers.get('content-type')?.includes('application/json'))return reply({error:'Gebruik JSON.'},415);
  const token=request.headers.get('authorization')?.match(/^Bearer (\S+)$/)?.[1];
  if(!token)return reply({error:'Meld je opnieuw aan.'},401);
  try{
    const raw=await request.text();if(raw.length>4096)return reply({error:'Ongeldige aanvraag.'},413);
    let body;try{body=JSON.parse(raw);}catch{return reply({error:'Ongeldige aanvraag.'},400);}
    if(body?.confirmation!=='VERWIJDER'||typeof body.password!=='string'||body.password.length<1||body.password.length>256)return reply({error:'Bevestig de verwijdering en vul je wachtwoord in.'},400);
    // De server verifieert de ingelogde identiteit. Een client-ID wordt nooit gebruikt.
    const authenticated=await admin.auth.getUser(token),user=authenticated.data?.user;
    if(authenticated.error||!user?.id||!user.email||!user.email_confirmed_at)return reply({error:'Meld je opnieuw aan met een bevestigd account.'},401);
    const ip=request.headers.get('x-forwarded-for')?.split(',')[0].trim()||'unknown';
    const limits=await Promise.all([
      admin.rpc('consume_athlete_login',{bucket_key:await hash('delete:user:'+user.id),max_attempts:5}),
      admin.rpc('consume_athlete_login',{bucket_key:await hash('delete:ip:'+ip),max_attempts:100}),
    ]);
    if(limits.some(limit=>limit.error))return reply({error:'Verwijderen is tijdelijk niet beschikbaar.'},503);
    if(limits.some(limit=>limit.data!==true))return reply({error:'Te veel pogingen. Probeer later opnieuw.'},429);
    if(user.factors?.some(factor=>factor.status==='verified')){
      let claims;try{claims=JSON.parse(atob(token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/')));}catch{return reply({error:'Bevestig eerst je tweestapsaanmelding.'},403);}
      if(claims.aal!=='aal2')return reply({error:'Bevestig eerst je tweestapsaanmelding.'},403);
    }
    // Apart clientobject: opnieuw aanmelden mag de server-adminsessie niet vervangen.
    const verifier=createClient(url,secret,options);
    try{
      const verified=await verifier.auth.signInWithPassword({email:user.email,password:body.password});
      if(verified.error||verified.data?.user?.id!==user.id)return reply({error:'Je identiteit kon niet opnieuw worden bevestigd.'},401);
      const removed=await admin.auth.admin.deleteUser(user.id,false);
      if(removed.error)return reply({error:'Het account kon niet worden verwijderd. Neem privé contact op.'},503);
      return reply({deleted:true});
    }finally{await verifier.auth.signOut({scope:'local'}).catch(()=>{});}
  }catch{return reply({error:'Het account kon niet worden verwijderd. Probeer later opnieuw.'},503);}
});
