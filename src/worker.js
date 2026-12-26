import { OAuthProvider, AuthorizationError } from '@cloudflare/workers-oauth-provider';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import {localLogin,startGoogle,finishGoogle} from './google.js';
import { operations } from './store.js';

const workflow = '使用本次對話或使用者指定且可處理的摘要。搜尋相關正式故事，核對個人貢獻、決策與成果。缺少的資訊填待補或待驗證。建立待審草稿並向使用者呈現全文與新增／更新提案。只有收到針對該版本的明確確認才能呼叫 review_draft。排程只送審。';
const api = {
  async fetch(request, env, ctx) {
    if (!ctx.auth?.scope.includes('stories')) return new Response('Missing stories scope', {status:403});
    const server = new McpServer({ name:'story-bank', version:'1.0.0' }, {instructions:workflow});
    server.registerPrompt('capture_story', {description:'從目前工作內容整理一則待審故事'}, () => ({
      messages:[{role:'user',content:{type:'text',text:workflow}}]
    }));
    for (const [name, op] of Object.entries(operations)) {
      server.registerTool(name, {description:op.description,inputSchema:op.schema.shape}, async input => {
        try {
          const value = await op.run(env.DB, op.schema.parse(input));
          return {content:[{type:'text',text:JSON.stringify(value)}]};
        } catch (error) {
          return {isError:true,content:[{type:'text',text:error.message}]};
        }
      });
    }
    const transport = new WebStandardStreamableHTTPServerTransport({sessionIdGenerator:undefined,enableJsonResponse:true});
    await server.connect(transport);
    return transport.handleRequest(request);
  }
};

const escape = value => String(value).replace(/[&<>"']/g, c => '&#'+c.charCodeAt(0)+';');
const login = {
  async fetch(req,env) {
    const path=new URL(req.url).pathname;
    const oauth=env.OAUTH_PROVIDER;
    try {
      if(path==='/auth/google/callback' && req.method==='GET') return await finishGoogle(req,env);
      if(path!=='/authorize') return new Response('Story Bank MCP: /mcp',{status:404});
      if(req.method==='GET'){
        const request=await oauth.parseAuthRequest(req);
        const detail=await oauth.describeConsent(request);
        const consent=await oauth.beginConsent(request);
        consent.headers.set('content-type','text/html;charset=utf-8');
        return new Response(`<!doctype html><html lang="zh-Hant"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Story Bank 授權</title><main><h1>授權存取 Story Bank</h1>
        <p>應用程式：${escape(detail.clientName)}（用戶端提供的名稱）</p><p>回呼主機：${escape(detail.redirectHost)}</p>
        <p>權限：${escape(request.scope.join(', '))}。stories 可讀寫你的故事。</p>
        ${detail.redirectIsLoopback?'<p>這會授權你電腦上的程式。請確認這次登入是你發起的。</p>':''}
        <form method="post"><input type="hidden" name="handle" value="${escape(consent.handle)}">
        ${localLogin(req,env)?'<label>本機測試密碼 <input type="password" autocomplete="current-password" name="password"></label>':'<p>請用獲准的 Google 帳號登入。</p>'}
        <button name="choice" value="allow">登入並授權</button><button name="choice" value="deny">取消</button></form></main></html>`,{headers:consent.headers});
      }
      if(req.method!=='POST') return new Response(null,{status:405});
      const form=await req.formData();
      const handle=String(form.get('handle'));
      if(form.get('choice')!=='allow'){
        const denied=await oauth.denyConsent(req,handle);
        return new Response(null,{status:302,headers:denied.headers});
      }
      if(!localLogin(req,env)) return await startGoogle(req,env,await oauth.approveConsent(req,handle));
      const password=form.get('password');
      if(typeof password!=='string' || !env.OWNER_SECRET || env.OWNER_SECRET.length<32) return new Response('未設定有效的個人存取密碼。',{status:403});
      const digest=value=>crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));
      if(!crypto.subtle.timingSafeEqual(await digest(password),await digest(env.OWNER_SECRET))) return new Response('授權失敗，請返回重試。',{status:403});
      const approval=await oauth.approveConsent(req,handle);
      const {redirectTo}=await oauth.completeAuthorization({request:approval.request,userId:'owner',scope:approval.request.scope,metadata:{},props:{userId:'owner'}});
      approval.headers.set('location',redirectTo);
      return new Response(null,{status:302,headers:approval.headers});
    } catch(error){
      if(error instanceof AuthorizationError) return new Response('授權要求無效或已失效，請重新連線。',{status:400});
      throw error;
    }
  }
};
export default {
  async fetch(req,env,ctx){
    const {origin,pathname}=new URL(req.url);
    if(pathname==='/authorize' || pathname==='/auth/google/callback') return provider(origin).fetch(req,env,ctx);
    const headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'Authorization, Content-Type, MCP-Protocol-Version, Mcp-Session-Id, Last-Event-ID','Access-Control-Allow-Methods':'GET, POST, DELETE, OPTIONS','Access-Control-Expose-Headers':'WWW-Authenticate, MCP-Protocol-Version, Mcp-Session-Id'};
    if(req.method==='OPTIONS') return new Response(null,{headers});
    const response=await provider(origin).fetch(req,env,ctx);
    const result=new Response(response.body,response);
    for(const [key,value] of Object.entries(headers)) result.headers.set(key,value);
    return result;
  }
};
function provider(origin){
  return new OAuthProvider({apiRoute:'/mcp',apiHandler:api,defaultHandler:login,authorizeEndpoint:'/authorize',tokenEndpoint:'/token',clientRegistrationEndpoint:'/register',
    scopesSupported:['stories','offline_access'],requiredScopes:['stories'],
    resourceMetadata:{resource:origin+'/mcp',authorization_servers:[origin]}});
}
