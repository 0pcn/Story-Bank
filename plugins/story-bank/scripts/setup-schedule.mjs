import {execFileSync} from 'node:child_process';
import {existsSync, readFileSync, mkdirSync, copyFileSync, writeFileSync, renameSync} from 'node:fs';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {createInterface} from 'node:readline/promises';
import {runAgent} from './scheduled-draft.mjs';

const win = process.platform === 'win32';
if (!win && process.platform !== 'darwin') throw Error('Daily scheduling supports Windows and macOS.');
const args = process.argv.slice(2);
const orca=args.at(-1)==="--orca";
if(orca) args.pop();
if(args.length && args.length!==3) throw Error("Expected repository, author email and HH:MM.");
const input = createInterface({input:process.stdin, output:process.stdout});
let repo, author, time;
try {
  const path = (args[0] ?? await input.question('Git project folder approved for daily capture: ')).trim().replace(/^"(.*)"$/, '$1');
  if (!path) throw Error('Select a repository.');
  repo = execFileSync('git',['-C',path,'rev-parse','--show-toplevel'],{encoding:'utf8'}).trim();
  let email = '';
  try { email = execFileSync('git',['-C',repo,'config','user.email'],{encoding:'utf8'}).trim(); } catch {}
  author = (args[1] ?? await input.question('Git author email ['+email+']: ')).trim() || email;
  time = (args[2] ?? await input.question('Daily local time [18:00]: ')).trim() || '18:00';
  if (!author || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw Error('Expected author email and HH:MM.');
} finally { input.close(); }
console.log('Checking unattended Codex and Story Bank OAuth...');
const calls = runAgent('Call story-bank list_projects once to verify connectivity.', true);
if (!calls.includes('list_projects')) throw Error('MCP verification failed.');
const dir = join(homedir(),'.story-bank');
mkdirSync(dir,{recursive:true});
const script = join(dir,'scheduled-draft.mjs');
for(const name of ['orca-capture.mjs','scheduled-draft.mjs']){
  const dest=join(dir,name);
  copyFileSync(new URL(name,import.meta.url),dest+'.tmp');
  renameSync(dest+'.tmp',dest);
}
const config=join(dir,'schedule.json');
const previous=existsSync(config)?JSON.parse(readFileSync(config,'utf8')):{};
const captureSince=orca?(previous.repo===repo && previous.captureSince || new Date().toISOString()):null;
writeFileSync(join(dir,'schedule.tmp'),JSON.stringify({repo,author,captureSince,path:process.env.PATH,codexHome:process.env.CODEX_HOME}),{mode:0o600});
renameSync(join(dir,'schedule.tmp'),join(dir,'schedule.json'));
if (win) {
  const ps = [
    '$ErrorActionPreference="Stop"',
    '$action=New-ScheduledTaskAction -Execute $env:SB_NODE -Argument ([string][char]34+$env:SB_SCRIPT+[char]34)',
    '$trigger=New-ScheduledTaskTrigger -Daily -At ([datetime]::ParseExact($env:SB_TIME,"HH:mm",$null))',
    '$settings=New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries',
    'Register-ScheduledTask -TaskName "Story Bank Daily Draft" -Action $action -Trigger $trigger -Settings $settings -User ([Security.Principal.WindowsIdentity]::GetCurrent().Name) -Force | Out-Null'
  ].join(';');
  execFileSync('powershell.exe',['-NoProfile','-Command',ps],{stdio:'inherit',env:{...process.env,SB_NODE:process.execPath,SB_SCRIPT:script,SB_TIME:time}});
} else {
  const label='com.storybank.daily-draft';
  const agents=join(homedir(),'Library','LaunchAgents');
  mkdirSync(agents,{recursive:true});
  const plist=join(agents,label+'.plist');
  const esc=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  const [hour,minute]=time.split(':').map(Number);
  writeFileSync(plist,`<?xml version="1.0"?><plist version="1.0"><dict><key>Label</key><string>${label}</string><key>ProgramArguments</key><array><string>${esc(process.execPath)}</string><string>${esc(script)}</string></array><key>StartCalendarInterval</key><dict><key>Hour</key><integer>${hour}</integer><key>Minute</key><integer>${minute}</integer></dict><key>StandardErrorPath</key><string>${esc(join(dir,'error.log'))}</string><key>StandardOutPath</key><string>${esc(join(dir,'daily.log'))}</string></dict></plist>`);
  const domain='gui/'+process.getuid();
  try {execFileSync('launchctl',['bootout',domain+'/'+label],{stdio:'ignore'});} catch {}
  execFileSync('launchctl',['bootstrap',domain,plist]);
}
console.log('Daily draft scheduled at '+time+' for '+repo+'. Review drafts in Story Bank.');
