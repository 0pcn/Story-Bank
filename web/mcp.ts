import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {ref} from 'vue';
import type {OAuthClientProvider} from '@modelcontextprotocol/sdk/client/auth.js';
let client:Client;
const base=location.origin+location.pathname;
export const endpoint=ref(import.meta.env.VITE_MCP_URL || localStorage.getItem('sb-endpoint') || (location.hostname==='localhost'?'http://localhost:8787/mcp':''));
const prefix=()=> 'sb:'+endpoint.value+':';
const read=(key:string)=>JSON.parse(sessionStorage.getItem(prefix()+key)||'null')??undefined;
const write=(key:string,value:unknown)=>sessionStorage.setItem(prefix()+key,JSON.stringify(value));
const provider:OAuthClientProvider={
  redirectUrl:base,
  clientMetadata:{client_name:'Story Bank 工作故事庫',redirect_uris:[base],grant_types:['authorization_code','refresh_token'],response_types:['code'],token_endpoint_auth_method:'none',scope:'stories offline_access'},
  state(){const state=crypto.randomUUID();write('state',state);return state},
  clientInformation:()=>read('client'),saveClientInformation:value=>write('client',value),
  tokens:()=>read('tokens'),saveTokens:value=>write('tokens',value),
  saveCodeVerifier:value=>write('verifier',value),codeVerifier:()=>read('verifier'),
  redirectToAuthorization:url=>location.assign(url),
  invalidateCredentials(scope){for(const key of scope==='all'?['tokens','client','verifier']:[scope])sessionStorage.removeItem(prefix()+key)}
};
export async function connect(){
  const url=new URL(endpoint.value);
  if(url.protocol!=='https:' && !(url.protocol==='http:' && ['localhost','127.0.0.1'].includes(url.hostname))) throw Error('請使用 HTTPS MCP 網址。');
  localStorage.setItem('sb-endpoint',url.href);
  const transport=new StreamableHTTPClientTransport(url,{authProvider:provider});
  const params=new URLSearchParams(location.search);
  if(params.has('error')){history.replaceState({},'',base);throw Error('登入已取消。')}
  if(params.has('code')){
    const state=read('state');
    history.replaceState({},'',base);
    if(!state || state!==params.get('state'))throw Error('登入驗證已過期，請重新登入。');
    sessionStorage.removeItem(prefix()+'state');
    await transport.finishAuth(params.get('code')!);
  }
  client=new Client({name:'story-bank-web',version:'1.0'});
  await client.connect(transport);
}
export function resume(){return Boolean(location.search || read('tokens'))}
export function logout(){provider.invalidateCredentials?.('all'); location.assign(base)}
export async function call<T>(name:string,args:Record<string,unknown>):Promise<T>{
  const result=await client.callTool({name,arguments:args});
  const content=result.content;
  if(!Array.isArray(content)||content[0]?.type!=='text')throw Error('無效的 MCP 回應');
  if(result.isError)throw Error(content[0].text);
  return JSON.parse(content[0].text);
}
