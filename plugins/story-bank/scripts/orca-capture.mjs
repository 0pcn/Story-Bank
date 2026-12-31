import {createHash, randomUUID} from 'node:crypto';
import {existsSync,mkdirSync,readFileSync,readdirSync,realpathSync,renameSync,statSync,writeFileSync,createReadStream} from 'node:fs';
import {homedir} from 'node:os';
import {join,relative,isAbsolute,sep,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

function inside(root,file){
  const rel=relative(realpathSync(root),realpathSync(file));
  return !isAbsolute(rel) && rel!=='..' && !rel.startsWith('..'+sep);
}
export function save(path,value){
  const temp=path+'.'+randomUUID();
  writeFileSync(temp,JSON.stringify(value),{mode:0o600});
  renameSync(temp,path);
}
export function capture(cfg,event,dir){
  if (!cfg.captureSince || event.hook_event_name!=='Stop' || !event.transcript_path || !event.cwd) return;
  if (!inside(cfg.repo,event.cwd)) return;
  const file=realpathSync(event.transcript_path);
  if (!file.endsWith('.jsonl') || !inside(join(cfg.codexHome||join(homedir(),'.codex'),'sessions'),file)) return;
  const key=createHash('sha256').update(cfg.repo+'\n'+cfg.captureSince+'\n'+file).digest('hex');
  mkdirSync(dir,{recursive:true,mode:0o700});
  save(join(dir,key+'.mark'),{file,repo:cfg.repo,since:cfg.captureSince,end:statSync(file).size});
}
export async function collect(cfg,dir){
  const messages=[], checkpoints=[];
  let characters=0;
  if (!cfg.captureSince || !existsSync(dir)) return {messages,checkpoints};
  for(const name of readdirSync(dir).filter(n=>n.endsWith('.mark'))){
    const mark=JSON.parse(readFileSync(join(dir,name)));
    if(mark.repo!==cfg.repo || mark.since!==cfg.captureSince || !existsSync(mark.file)) continue;
    if(!inside(join(cfg.codexHome||join(homedir(),'.codex'),'sessions'),mark.file))continue;
    const cursor=join(dir,name+'.cursor');
    const last=existsSync(cursor)?JSON.parse(readFileSync(cursor)):{offset:0,inProject:false};
    const start=last.offset;
    let inProject=last.inProject;
    if(start>=mark.end)continue;
    const stream=createReadStream(mark.file,{start,end:mark.end-1});
    let offset=start, authorized=start>0;
    // Raw byte offsets allow appends during summarization and retries after failure.
    let tail=Buffer.alloc(0);
    chunks: for await(const chunk of stream){
      const buf=Buffer.concat([tail,chunk]); let pos=0;
      for(let nl;(nl=buf.indexOf(10,pos))!==-1;){
        const r=JSON.parse(buf.subarray(pos,nl).toString('utf8')); offset+=nl-pos+1;pos=nl+1;
        const p=r.payload;
        if(r.type==='session_meta'){
          authorized=p.originator==='orca_desktop' && p.cwd && inside(cfg.repo,p.cwd);
          inProject=Boolean(authorized);
          if(!authorized)break chunks;
        }
        if(r.type==='turn_context' && p?.cwd){
          inProject=existsSync(p.cwd) && inside(cfg.repo,p.cwd);
        }
        if(!inProject || !authorized || !(Date.parse(r.timestamp)>=Date.parse(cfg.captureSince)) || r.type!=='response_item' || p?.type!=='message')continue;
        if(p.role!=='user' && !(p.role==='assistant' && p.phase==='final_answer'))continue;
        const text=(p.content||[]).filter(v=>['input_text','output_text'].includes(v.type)).map(v=>v.text).join('\n').trim();
        if(!text || /^(?:<|# AGENTS\.md)/i.test(text))continue;
        characters+=Math.min(text.length,3000);
        messages.push({session:name.slice(0,10),role:p.role,text:text.slice(0,3000)});
        if(characters>=40000)break chunks;
      }
      if(!authorized && pos>0){offset=0;break}
      tail=buf.subarray(pos);
    }
    if(authorized && offset>start)checkpoints.push({cursor,state:{offset,inProject}});
    if(characters>=40000)break;
  }
  return {messages,checkpoints};
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const dir=join(homedir(),'.story-bank'), config=join(dir,'schedule.json');
  if(existsSync(config)){
    const cfg=JSON.parse(readFileSync(config));
    if(cfg.captureSince) capture(cfg,JSON.parse(readFileSync(0,'utf8')),join(dir,'orca-queue'));
  }
}
