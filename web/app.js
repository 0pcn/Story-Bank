import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
const $=id=>document.getElementById(id);
const fields={project:'專案',title:'標題',context:'背景與目標',action:'我的行動',decision:'關鍵取捨',result:'成果與依據'};
let client, mode='inbox', cursor=null, busy=false;
const base=location.origin+location.pathname;
const endpoint=$('endpoint');
endpoint.value=import.meta.env.VITE_MCP_URL || localStorage.getItem('sb-endpoint') || (location.hostname==='localhost'?'http://localhost:8787/mcp':'');
const prefix=()=> 'sb:'+endpoint.value+':';
const read=key=>JSON.parse(sessionStorage.getItem(prefix()+key)||'null')??undefined;
const write=(key,value)=>sessionStorage.setItem(prefix()+key,JSON.stringify(value));
const provider={
  redirectUrl:base,
  clientMetadata:{client_name:'Story Bank 工作故事庫',redirect_uris:[base],grant_types:['authorization_code','refresh_token'],response_types:['code'],token_endpoint_auth_method:'none',scope:'stories offline_access'},
  state(){const state=crypto.randomUUID();write('state',state);return state},
  clientInformation:()=>read('client'),saveClientInformation:value=>write('client',value),
  tokens:()=>read('tokens'),saveTokens:value=>write('tokens',value),
  saveCodeVerifier:value=>write('verifier',value),codeVerifier:()=>read('verifier'),
  redirectToAuthorization:url=>location.assign(url),
  invalidateCredentials(scope){for(const key of scope==='all'?['tokens','client','verifier']:[scope])sessionStorage.removeItem(prefix()+key)}
};
async function connect(){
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
    await transport.finishAuth(params.get('code'));
  }
  client=new Client({name:'story-bank-web',version:'1.0'});
  await client.connect(transport);
  $('login').hidden=true;$('library').hidden=false;$('connection').textContent='已連線';
  await load();
}
async function call(name,args){
  const result=await client.callTool({name,arguments:args});
  if(result.isError)throw Error(result.content[0].text);
  return JSON.parse(result.content[0].text);
}
function el(tag,text){const node=document.createElement(tag);node.textContent=text;return node}
async function run(fn){
  if(busy)return;
  busy=true;$('status').textContent='處理中…';
  try{await fn();$('status').textContent=''}catch(e){$('status').textContent=e.message==='Unauthorized'?'正在前往登入頁面…':e.message}
  finally{busy=false}
}
function button(label,fn,primary=false){const b=el('button',label);if(primary)b.className='primary';b.onclick=()=>run(fn);return b}
function card(row){
  const article=el('article','');
  article.append(el('small',(row.version===1?'新增故事':'更新故事')+' · v'+row.version+' · '+row.created.slice(0,10)),el('h2',row.content.title));
  const details=el('dl','');
  for(const [key,label] of Object.entries(fields).slice(2))details.append(el('dt',label),el('dd',row.content[key]));
  if(mode==='stories'){
    const disclosure=el('details','');
    const summary=el('summary','');
    summary.append(...article.childNodes);
    disclosure.append(summary,details);
    article.append(disclosure);
  }else article.append(details);
  if(mode==='inbox'){
    const actions=el('div','');actions.className='actions';
    const review=async decision=>{await call('review_draft',{draftId:row.id,revision:row.revision,decision});await load()};
    actions.append(button('確認入庫',()=>review('approved'),true),button('修改草稿',()=>{
      const editor=el('div','');const inputs={};
      for(const [key,label] of Object.entries(fields)){const field=el('label',label);inputs[key]=el('textarea',row.content[key] || (key==='project'?'未分類':''));field.append(inputs[key]);editor.append(field)}
      editor.append(button('儲存修改',async()=>{const content=Object.fromEntries(Object.entries(inputs).map(([k,v])=>[k,v.value]));await call('revise_draft',{draftId:row.id,revision:row.revision,content});await load()},true),button('取消',()=>load()));
      article.replaceChildren(editor);
    }),button('略過',()=>review('skipped')));
    article.append(actions);
  }
  return article;
}
async function load(append=false){
  const pending=mode==='inbox';
  if(!append){
    const selected=$('project').value;
    const projects=await call('list_projects',{});
    $('project').replaceChildren(new Option('全部專案',''),...projects.map(name=>new Option(name,name)));
    if(projects.includes(selected))$('project').value=selected;
  }
  const data=await call(pending?'list_drafts':'search_stories',{project:$('project').value,cursor:append?cursor:'',...(pending?{}:{query:$('query').value})});
  $('search').hidden=pending;$('title').textContent=pending?'待審草稿':'已確認故事';
  for(const id of ['inbox','stories'])$(id).setAttribute('aria-pressed',String(id===mode));
  if(!append)$('items').replaceChildren();
  const groups=new Map(Array.from($('items').querySelectorAll('section[data-project]'),node=>[node.dataset.project,node]));
  for(const row of data.items){
    const name=row.content.project || '未分類';
    let group=groups.get(name);
    if(!group){
      group=el('section','');group.dataset.project=name;group.append(el('h2',name));groups.set(name,group);$('items').append(group);
    }
    group.append(card(row));
  }
  if(!$('items').children.length){const empty=el('p',pending?'目前沒有待審草稿。可以在 Agent 對話裡說「把這次工作記到 Story Bank」。':'沒有符合條件的已確認故事。');empty.className='empty';$('items').append(empty)}
  cursor=data.nextCursor;$('more').hidden=!cursor;
}
$('project').onchange=()=>run(()=>load());
$('connect').onsubmit=e=>{e.preventDefault();run(connect)};
$('search').onsubmit=e=>{e.preventDefault();run(()=>load())};
for(const id of ['inbox','stories'])$(id).onclick=()=>run(async()=>{mode=id;await load()});
$('more').onclick=()=>run(()=>load(true));
$('logout').onclick=()=>{provider.invalidateCredentials('all');location.assign(base)};
if(location.search || read('tokens'))run(connect);
