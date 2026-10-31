// Isolated short-lived Device Farm Windows Chrome viewer; no host secret sent.
import {execFileSync,spawn} from 'node:child_process';
import {readFile,writeFile} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
import net from 'node:net';
const aws='/usr/local/bin/aws',args=['--profile','default','--region','us-west-2','devicefarm'];
const call=(...a)=>{const s=execFileSync(aws,[...args,...a,'--output','json'],{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:60000});return s.trim()?JSON.parse(s):{};};
let project;
try{
 const out=JSON.parse(await readFile('.local/pilot/deployment.json','utf8'));
 const siteUrl=out.find(x=>x.OutputKey==='FrontendUrl').OutputValue,inviteUrl=await new Promise((resolve,reject)=>{const s=net.connect('.local/pilot/temporary-invite.sock');let x='';s.on('data',d=>x+=d);s.on('end',()=>resolve(x));s.on('error',reject)});
 const created=call('create-test-grid-project','--name','semk2-temporary-'+randomBytes(6).toString('hex'));project=created.testGridProject.arn;
 const signed=call('create-test-grid-url','--project-arn',project,'--expires-in-seconds','600').url;
 const child=spawn('python3',['checks/network-windows-viewer.py'],{stdio:['pipe','pipe','ignore']});let result='';child.stdout.on('data',x=>{result+=x;if(result.length>100000)child.kill()});
 const turn=process.env.PILOT_TURN_TEST_FILE?JSON.parse(await readFile(process.env.PILOT_TURN_TEST_FILE,'utf8')):undefined;
 child.stdin.end(JSON.stringify({siteUrl,inviteUrl,webdriverUrl:signed,turn})+'\n');
 const code=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>{child.kill();reject(Error('Timeout'))},330000);child.on('error',()=>{clearTimeout(timer);reject(Error('Start failed'))});child.on('close',c=>{clearTimeout(timer);resolve(c)})});
 const report=JSON.parse(result);await writeFile('network-windows-report.json',JSON.stringify(report,null,2)+'\n',{mode:0o600});console.log(JSON.stringify(report));if(code!==0)process.exitCode=1;
}catch{console.error('Windows viewer test failed; private invitations and access URLs were not printed.');process.exitCode=1;}
finally{if(project){try{call('delete-test-grid-project','--project-arn',project);console.log('WINDOWS_TEST_PROJECT_DELETED');}catch{console.error('WARNING: Windows test project requires cleanup');process.exitCode=1;}}}
