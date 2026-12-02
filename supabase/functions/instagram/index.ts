import {createClient} from 'npm:@supabase/supabase-js@2.120.0';

const get = (name: string) => Deno.env.get(name) ?? '';
const origin = get('FSM_APP_ORIGIN') || 'https://fsm-post-scheduler.vercel.app';
const supabaseUrl = get('SUPABASE_URL');
const callback = (get('FSM_SUPABASE_PUBLIC_URL') || supabaseUrl) + '/functions/v1/instagram';
const appId = get('INSTAGRAM_APP_ID');
const appSecret = get('INSTAGRAM_APP_SECRET');
const graph = 'https://graph.instagram.com';
const version = 'v27.0';
const configured = Boolean(appId && appSecret);
const serviceKey = get('SUPABASE_SERVICE_ROLE_KEY') || Object.values(JSON.parse(get('SUPABASE_SECRET_KEYS') || '{}'))[0] as string;
const supabase = createClient(supabaseUrl, serviceKey, {auth:{persistSession:false,autoRefreshToken:false}});
const appKey = get('SUPABASE_ANON_KEY') || Object.values(JSON.parse(get('SUPABASE_PUBLISHABLE_KEYS') || '{}'))[0] as string;
const userAuth = createClient(supabaseUrl, appKey, {auth:{persistSession:false,autoRefreshToken:false}});
const permissions = ['instagram_business_basic','instagram_business_content_publish'];
const cors = {'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info','Access-Control-Allow-Methods':'POST, OPTIONS','Vary':'Origin'};
const headers = {...cors,'Cache-Control':'no-store','Referrer-Policy':'no-referrer'};

const json = (body: unknown, status=200) => Response.json(body, {status,headers});
const redirect = (result: string) => new Response(null,{status:303,headers:{...headers,Location:new URL('/?instagram='+result+'#Social%20Accounts',origin).href}});
async function rpc<T = unknown>(name: string, args: Record<string,unknown> = {}): Promise<T> {
  const {data,error} = await supabase.schema('fsm').rpc(name,args);
  if (error) throw new Error('Scheduler database request failed.');
  return data as T;
}

const bytes = new TextEncoder();
async function encryptionKey() {
  const material = await crypto.subtle.digest('SHA-256',bytes.encode('fsm-instagram-token:'+appSecret));
  return crypto.subtle.importKey('raw',material,'AES-GCM',false,['encrypt','decrypt']);
}
async function encrypt(token: string, owner: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:bytes.encode(owner)},await encryptionKey(),bytes.encode(token));
  return btoa(String.fromCharCode(...iv,...new Uint8Array(cipher)));
}
async function decrypt(value: string, owner: string) {
  const data = Uint8Array.from(atob(value),c=>c.charCodeAt(0));
  const token = await crypto.subtle.decrypt({name:'AES-GCM',iv:data.slice(0,12),additionalData:bytes.encode(owner)},await encryptionKey(),data.slice(12));
  return new TextDecoder().decode(token);
}

class InstagramError extends Error {
  temporary: boolean;
  constructor(temporary: boolean) {
    super('Instagram rejected the request.');
    this.temporary=temporary;
  }
}
async function instagram(url: string | URL, options: RequestInit = {}) {
  const response = await fetch(url,{...options,redirect:'error',signal:AbortSignal.timeout(8000)});
  const body = await response.json();
  if (!response.ok || body.error) throw new InstagramError(response.status===429 || response.status>=500 || body.error?.is_transient===true);
  return body;
}
function graphCall(path: string, token: string, fields?: Record<string,string>) {
  const authorization = {Authorization:'Bearer '+token};
  if (fields) return instagram(graph+'/'+version+'/'+path,{method:'POST',headers:authorization,body:new URLSearchParams(fields)});
  return instagram(graph+'/'+version+'/'+path,{headers:authorization});
}

async function oauthCallback(url: URL) {
  if (!configured) return redirect('unavailable');
  const nonce = url.searchParams.get('state') ?? '';
  if (!/^[0-9a-f-]{36}$/i.test(nonce)) return redirect('invalid');
  try {
    const account = await rpc<string|null>('instagram_consume',{nonce});
    if (!account) return redirect('invalid');
    const code = url.searchParams.get('code');
    if (!code) return redirect('cancelled');
    const short = await instagram('https://api.instagram.com/oauth/access_token',{method:'POST',body:new URLSearchParams({
      client_id:appId,client_secret:appSecret,grant_type:'authorization_code',redirect_uri:callback,code,
    })});
    const entry = short.data?.[0] ?? short;
    if (!entry.access_token) return redirect('failed');
    const granted = Array.isArray(entry.permissions) ? entry.permissions : (entry.permissions ?? '').split(',');
    if (granted.some(Boolean) && !permissions.every(permission=>granted.includes(permission))) return redirect('permissions');
    const query = new URLSearchParams({grant_type:'ig_exchange_token',client_secret:appSecret,access_token:entry.access_token});
    const long = await instagram(graph+'/access_token?'+query);
    if (!long.access_token || !Number.isFinite(long.expires_in)) return redirect('failed');
    const profile = await graphCall('me?fields=user_id,username',long.access_token);
    const id = String(profile.user_id ?? '');
    if (!/^\d+$/.test(id) || typeof profile.username !== 'string') return redirect('failed');
    await rpc('instagram_connect',{account,ig_id:id,handle:profile.username,cipher:await encrypt(long.access_token,account),
      expiry:new Date(Date.now()+long.expires_in*1000).toISOString()});
    return redirect('connected');
  } catch {
    return redirect('failed');
  }
}

type Job = {post_id:string,lease:string,state:string,owner_id:string,instagram_id:string,container_id:string|null,
  encrypted_token:string|null,expires_at:string|null,object_path:string|null,caption:string,attempts:number};
async function processJob(job: Job) {
  const {post_id:job_id,lease:lock_id,state,container_id,instagram_id,owner_id,object_path,encrypted_token,expires_at,attempts} = job;
  const advance = (next_state:string, options:Record<string,unknown>={}) => rpc<boolean>('instagram_advance',{job_id,lock_id,next_state,...options});
  const recovery = state==='publishing';
  const review = (failure:string) => advance('review',{failure});
  if (!encrypted_token || !expires_at || +new Date(expires_at)<=Date.now()) {
    const failure='Instagram connection is missing or expired. Reconnect the account.';
    if (recovery) await review(failure); else await advance('failed',{failure});
    return;
  }
  let token: string;
  try { token=await decrypt(encrypted_token,owner_id); }
  catch {
    if (recovery) await review('Reconnect Instagram and check whether the Reel was published.');
    else await advance('failed',{failure:'Reconnect Instagram to publish Reels.'});
    return;
  }
  if (!recovery && !container_id && +new Date(expires_at)-Date.now()<14*86400_000) {
    try {
      const query=new URLSearchParams({grant_type:'ig_refresh_token',access_token:token});
      const refreshed=await instagram(graph+'/refresh_access_token?'+query);
      if (refreshed.access_token && Number.isFinite(refreshed.expires_in)) {
        const saved=await rpc<boolean>('instagram_refresh',{account:owner_id,previous:encrypted_token,
          cipher:await encrypt(refreshed.access_token,owner_id),expiry:new Date(Date.now()+refreshed.expires_in*1000).toISOString()});
        if (saved) token=refreshed.access_token;
        else { await advance('processing',{postpone:true}); return; }
      }
    } catch { /* The existing token is still within its validity window. */ }
  }
  if (!container_id) {
    if (!object_path) { await advance('failed',{failure:'The attached video is unavailable.'}); return; }
    try {
      const {data,error} = await supabase.storage.from('fsm-media').createSignedUrl(object_path,1800);
      if (error || !data?.signedUrl) throw new Error('Video URL unavailable');
      const container = await graphCall(instagram_id+'/media',token,{
        media_type:'REELS',video_url:data.signedUrl,caption:job.caption,share_to_feed:'true',
      });
      if (!/^\d+$/.test(String(container.id ?? ''))) throw new Error('Container missing');
      await advance('processing',{container:String(container.id),postpone:true});
    } catch(error) {
      if (attempts<3 && (!(error instanceof InstagramError) || error.temporary)) await advance('processing',{postpone:true});
      else await advance('failed',{failure:'Instagram could not prepare the video. Check the video format and account permissions.'});
    }
    return;
  }
  let status: string;
  try { status=(await graphCall(container_id+'?fields=status_code',token)).status_code; }
  catch(error) {
    if (attempts<6 && (!(error instanceof InstagramError) || error.temporary)) await advance(state,{postpone:true});
    else if (recovery) await review('Check Instagram to verify whether the Reel was published.');
    else await advance('failed',{failure:'Instagram could not confirm the video is ready.'});
    return;
  }
  if (status==='PUBLISHED') { await advance('published'); return; }
  if (['EXPIRED','ERROR'].includes(status)) {
    await advance('failed',{failure:'Instagram reported that the Reel container failed or expired.'});
    return;
  }
  if (recovery) {
    if (attempts<7) await advance('publishing',{postpone:true});
    else await review('Instagram did not confirm publication. Check your Instagram profile before reposting.');
    return;
  }
  if (status!=='FINISHED') {
    if (attempts<6) await advance('processing',{postpone:true});
    else await advance('failed',{failure:'Instagram did not finish preparing the Reel.'});
    return;
  }
  // Persist the intent before calling Meta. A later invocation observes the
  // container and never repeats a publish request whose outcome is uncertain.
  if (!await advance('publishing')) return;
  try {
    const result = await graphCall(instagram_id+'/media_publish',token,{creation_id:container_id});
    if (!/^\d+$/.test(String(result.id ?? ''))) throw new Error('Published media ID missing');
    await advance('published',{published_id:String(result.id)});
  } catch {
    await advance('publishing',{postpone:true});
  }
}

Deno.serve(async request=>{
  if (request.method==='OPTIONS') return new Response(null,{status:204,headers});
  const url=new URL(request.url);
  if (request.method==='GET' && (url.searchParams.has('code') || url.searchParams.has('error') || url.searchParams.has('state'))) {
    return oauthCallback(url);
  }
  if (request.method!=='POST') return json({error:'Method not allowed.'},405);
  const action=url.searchParams.get('action');
  try {
    if (action==='worker') {
      const key=request.headers.get('x-fsm-worker-key') ?? '';
      if (!/^[0-9a-f-]{72}$/i.test(key) || !await rpc('instagram_worker_auth',{value:key})) return json({error:'Unauthorized.'},401);
      if (!configured) return json({configured:false});
      const job=await rpc<Job|null>('instagram_claim');
      if (job) await processJob(job);
      return json({processed:Boolean(job)});
    }
    if (request.headers.get('Origin')!==origin) return json({error:'Unauthorized.'},401);
    const token=request.headers.get('Authorization')?.match(/^Bearer (\S+)$/i)?.[1];
    if (!token) return json({error:'Sign in to connect Instagram.'},401);
    const {data,error}=await userAuth.auth.getUser(token);
    if (error || !data.user) return json({error:'Sign in to connect Instagram.'},401);
    const account=data.user.id;
    if (action==='status') return json({configured,account:configured?await rpc('instagram_info',{account}):null});
    if (action==='disconnect') { await rpc('instagram_disconnect',{account}); return json({disconnected:true}); }
    if (action!=='connect') return json({error:'Unknown action.'},404);
    if (!configured) return json({error:'Instagram setup is pending.'},503);
    const nonce=await rpc<string>('instagram_begin',{account});
    const params=new URLSearchParams({client_id:appId,redirect_uri:callback,response_type:'code',
      enable_fb_login:'0',force_reauth:'true',scope:permissions.join(','),state:nonce});
    return json({url:'https://www.instagram.com/oauth/authorize?'+params});
  } catch {
    return json({error:'The Instagram request could not be completed.'},500);
  }
});
