import {createRemoteJWKSet, jwtVerify} from 'jose';

const googleKeys=createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));
export function localLogin(req,env){
  return !env.GOOGLE_CLIENT_ID && env.LOCAL_TEST_LOGIN==='1' &&
    ['localhost','127.0.0.1'].includes(new URL(req.url).hostname);
}
function callback(req){return new URL('/auth/google/callback',req.url).href}
export async function startGoogle(req,env,approval){
  if(!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET || !env.OWNER_EMAIL)
    return new Response('請先設定 Google 登入與個人帳號。',{status:503});
  const verifier=crypto.randomUUID()+crypto.randomUUID();
  const nonce=crypto.randomUUID();
  const {state,headers}=await env.OAUTH_PROVIDER.beginUpstream(approval.request,{data:{verifier,nonce},headers:approval.headers});
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier));
  const challenge=btoa(String.fromCharCode(...new Uint8Array(hash))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
  const dest=new URL('https://accounts.google.com/o/oauth2/v2/auth');
  dest.search=new URLSearchParams({client_id:env.GOOGLE_CLIENT_ID,redirect_uri:callback(req),response_type:'code',scope:'openid email',nonce,state,code_challenge:challenge,code_challenge_method:'S256'});
  headers.set('location',dest);
  return new Response(null,{status:302,headers});
}
export async function finishGoogle(req,env){
  const oauth=env.OAUTH_PROVIDER;
  const {request,data,headers}=await oauth.finishUpstream(req);
  const code=new URL(req.url).searchParams.get('code');
  if(!code)return new Response('Google 登入已取消。',{status:403,headers});
  const response=await fetch('https://oauth2.googleapis.com/token',{method:'POST',body:new URLSearchParams({
    code,code_verifier:data.verifier,client_id:env.GOOGLE_CLIENT_ID,client_secret:env.GOOGLE_CLIENT_SECRET,
    redirect_uri:callback(req),grant_type:'authorization_code'})});
  if(!response.ok)return new Response('Google 登入失敗，請重新連線。',{status:403,headers});
  const {id_token}=await response.json();
  let claims;
  try{
    ({payload:claims}=await jwtVerify(id_token,googleKeys,{issuer:['accounts.google.com','https://accounts.google.com'],audience:env.GOOGLE_CLIENT_ID,algorithms:['RS256'],requiredClaims:['exp','sub','email','nonce']}));
  }catch{return new Response('Google 身分驗證失敗。',{status:403,headers})}
  const email=String(claims.email).toLowerCase();
  const allowed=claims.nonce===data.nonce && claims.email_verified===true && email===env.OWNER_EMAIL.trim().toLowerCase() &&
    (env.OWNER_GOOGLE_SUB ? claims.sub===env.OWNER_GOOGLE_SUB : email.endsWith('@gmail.com') || Boolean(claims.hd));
  if(!allowed)return new Response('這個 Google 帳號沒有此故事庫的權限。',{status:403,headers});
  const {redirectTo}=await oauth.completeAuthorization({request,userId:claims.sub,metadata:{},scope:request.scope,props:{userId:claims.sub,email}});
  headers.set('location',redirectTo);
  return new Response(null,{status:302,headers});
}
