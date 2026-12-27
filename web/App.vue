<script setup lang="ts">
import {ref, computed, onMounted} from 'vue';
import {endpoint, connect, call, logout, resume} from './mcp';

const fields={project:'專案',title:'標題',context:'背景與目標',action:'我的行動',decision:'關鍵取捨',result:'成果與依據'};
type Content=Record<keyof typeof fields,string>;
interface Row {id:string; revision:number; version:number; created:string; content:Content}
const connected=ref(false), pending=ref(true), busy=ref(false), status=ref('');
const project=ref(''), projects=ref<string[]>([]), query=ref(''), cursor=ref<string|null>(null);
const rows=ref<Row[]>([]), editing=ref(''), changes=ref<Content>();
const groups=computed(()=>{
  const map=new Map<string,Row[]>();
  for(const row of rows.value){
    const name=row.content.project || '未分類';
    if(!map.has(name)) map.set(name,[]);
    map.get(name)!.push(row);
  }
  return map;
});
async function run(fn:()=>Promise<void>){
  if(busy.value)return;
  busy.value=true; status.value='處理中…';
  try {await fn();status.value=''} catch(e){status.value=e instanceof Error?e.message:String(e)}
  finally {busy.value=false}
}
async function load(append=false){
  if(!append){
    projects.value=await call<string[]>('list_projects',{});
    if(!projects.value.includes(project.value)) project.value='';
  }
  const page=await call<{items:Row[];nextCursor:string|null}>(pending.value?'list_drafts':'search_stories',{
    project:project.value,cursor:append?cursor.value:'',...(pending.value?{}:{query:query.value})
  });
  rows.value=append?[...rows.value,...page.items]:page.items;
  cursor.value=page.nextCursor; editing.value='';
}
async function login(){await connect();connected.value=true;await load()}
async function switchMode(value:boolean){pending.value=value;rows.value=[];cursor.value=null;await load()}
function review(row:Row,decision:string){return run(async()=>{
  await call('review_draft',{draftId:row.id,revision:row.revision,decision});await load();
})}
function edit(row:Row){editing.value=row.id; changes.value={...row.content,project:row.content.project||'未分類'}}
function save(row:Row){return run(async()=>{
  await call('revise_draft',{draftId:row.id,revision:row.revision,content:changes.value});await load();
})}
onMounted(()=>{if(resume())run(login)});
</script>
<template>
<header><div class="brand"><span class="mark">▥</span> Story Bank</div><span id="connection">{{connected?'已連線':'尚未連線'}}</span></header>
<main>
<nav v-if="connected"><button :disabled="busy" :aria-pressed="pending" @click="run(()=>switchMode(true))">待審草稿</button><button :disabled="busy" :aria-pressed="!pending" @click="run(()=>switchMode(false))">已確認故事</button><button id="logout" @click="logout">登出</button></nav>
<div class="cover"><h1>{{connected?(pending?'待審草稿':'已確認故事'):'工作故事庫'}}</h1><div class="books" aria-hidden="true"><i v-for="n in 5" :key="n"/></div></div>
<section v-if="!connected"><a class="preview" href="./project-preview.html">瀏覽專案書架範例</a><form id="connect" @submit.prevent="run(login)"><label for="endpoint">Story Bank MCP 網址</label><input id="endpoint" type="url" required v-model="endpoint"><button :disabled="busy">登入故事庫</button></form></section>
<section v-else><label for="project">專案 </label><select id="project" :disabled="busy" v-model="project" @change="run(()=>load())"><option value="">全部專案</option><option v-for="p in projects" :key="p">{{p}}</option></select>
<form id="search" v-if="!pending" @submit.prevent="run(()=>load())"><input v-model="query" aria-label="搜尋故事" placeholder="搜尋故事或技術決策"><button :disabled="busy">搜尋</button></form>
<div id="items"><section v-for="[name,items] in groups" :key="name" :data-project="name"><h2>{{name}}</h2>
<article v-for="row in items" :key="row.id">
<form v-if="editing===row.id && changes" @submit.prevent="save(row)"><label v-for="(label,k) in fields" :key="k">{{label}}<textarea v-model="changes[k]"/></label><button class="primary" :disabled="busy">儲存修改</button><button type="button" @click="editing=''">取消</button></form>
<component v-else :is="pending?'div':'details'"><component :is="pending?'div':'summary'"><small>{{row.version===1?'新增故事':'更新故事'}} · v{{row.version}} · {{row.created.slice(0,10)}}</small><h2>{{row.content.title}}</h2></component>
<dl><template v-for="(label,k) in fields" :key="k"><template v-if="k!=='project' && k!=='title'"><dt>{{label}}</dt><dd>{{row.content[k]}}</dd></template></template></dl>
<div v-if="pending" class="actions"><button class="primary" :disabled="busy" @click="review(row,'approved')">確認入庫</button><button :disabled="busy" @click="edit(row)">修改草稿</button><button :disabled="busy" @click="review(row,'skipped')">略過</button></div></component>
</article></section><p class="empty" v-if="!busy && !rows.length">{{pending?'目前沒有待審草稿。可以在 Agent 對話裡說「把這次工作記到 Story Bank」。':'沒有符合條件的已確認故事。'}}</p></div>
<button v-if="cursor" :disabled="busy" @click="run(()=>load(true))">載入更多</button></section><p role="status" id="status">{{status}}</p></main>
</template>
