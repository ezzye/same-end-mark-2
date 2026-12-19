// Optional foreground companion for an always-on computer. It runs the same
// browser UI as a phone and never reads a host profile or exports a credential.
import {chromium} from 'playwright';
import {mkdir,lstat,readdir,readFile,writeFile} from 'node:fs/promises';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {createInterface} from 'node:readline/promises';
import {Writable} from 'node:stream';
import {setTimeout as wait} from 'node:timers/promises';

const site='https://www.sameend.com/';
const marker='same-end-paired-browser/1\n';
class Advice extends Error {}
const privateFolder=async path=>{
 const stat=await lstat(path);
 if(!stat.isDirectory()||stat.isSymbolicLink()||process.getuid&&(stat.uid!==process.getuid()||(stat.mode&0o077)!==0))
  throw new Advice('Choose a private folder owned by this user.');
};
export async function keeperProfile(root){
 // Never point Chromium at an existing personal browser profile.
 await mkdir(root,{recursive:true,mode:0o700});
 await privateFolder(root);
 const tag=join(root,'device'),entries=await readdir(root);
 if(!entries.length)await writeFile(tag,marker,{flag:'wx',mode:0o600});
 if(entries.some(e=>!['device','profile'].includes(e))||!(await lstat(tag)).isFile()||await readFile(tag,'utf8')!==marker)
  throw new Advice('This folder belongs to another application.');
 const profile=join(root,'profile');
 await mkdir(profile,{recursive:true,mode:0o700});await privateFolder(profile);
 return profile;
}

export function pairingAddress(text,base=site){
 const raw=text.trim();
 // A regular invitation, an owner key and links on other sites are never accepted.
 if(raw.startsWith(base)&&/^#pair=[a-zA-Z0-9_-]{21}[AQgw]\.[a-zA-Z0-9_-]{43}$/.test(raw.slice(base.length)))return raw;
 throw new Advice('Choose Pair another device and copy the one-use pairing link.');
}

async function prompt(signal){
 const input=process.stdin;
 const sink=new Writable({write(_chunk,_encoding,done){done();}});
 const terminal=!!input.isTTY;
 const line=createInterface({input,output:sink,terminal,historySize:0});
 try{
  process.stderr.write('Paste the pairing link from your own room and press Enter. Input is hidden.\n');
  return await line.question('',{signal});
 }finally{line.close();}
}

// Tests inject a loopback origin and a disposable profile. Neither is a URL
// option on the command line. Never print a Playwright exception or a URL.
export async function runKeeper({root,signal,base=site,readLink=prompt,log=console.log,channel='chrome',connected}){
 if(base!==site&&!/^http:\/\/127\.0\.0\.1:\d+\/$/.test(base))throw new Advice('Unknown site.');
 const profile=await keeperProfile(root);
 const context=await chromium.launchPersistentContext(profile,{
  ...(channel==='chrome'?{channel}:{}),chromiumSandbox:true,headless:true,serviceWorkers:'block',
  acceptDownloads:false,permissions:[],handleSIGINT:false,handleSIGTERM:false,
  args:base===site?[]:['--allow-loopback-in-peer-connection','--disable-features=WebRtcHideLocalIpsWithMdns']
 });
 const stop=()=>{void context.close().catch(()=>{});};
 try{
  signal.addEventListener('abort',stop,{once:true});signal.throwIfAborted();
  const page=context.pages()[0]??await context.newPage();
  context.on('page',other=>{if(other!==page)void other.close().catch(()=>{});});
  // Only top-level documents from the expected site can receive a pairing link.
  await context.route('**/*',route=>{
   const request=route.request();
   return request.isNavigationRequest()&&new URL(request.url()).origin!==new URL(base).origin?route.abort():route.continue();
  });
  page.on('dialog',dialog=>{void dialog.dismiss().catch(()=>{});});
  await page.goto(base,{waitUntil:'domcontentloaded'});
  await page.waitForSelector('#join:enabled',{state:'attached'});
  const resume=page.locator('#kept-list .kept-resume');
  await resume.first().waitFor({state:'attached',timeout:3500}).catch(error=>{if(error.name!=='TimeoutError')throw error;});
  const count=await resume.count();
  if(count>1)throw new Advice('This copy can keep one room. Use the browser to choose a room.');
  if(count)await resume.click();
  else{
   const link=pairingAddress(await readLink(signal),base);
   if(page.url()!==base)throw new Advice('The website changed. Start again.');
   await page.goto(link);
   await page.click('#accept-pair[open] #accept-keep');
  }
  const chip=page.locator('#device-chip');
  try{await chip.waitFor({timeout:30000});}
  catch{throw new Advice('Could not open the paired room. Check your connection and try again with a fresh link if needed.');}
  const done=page.locator('#device-close');
  if(await done.isVisible())await done.click();
  connected?.(page);
  let previous='';
  while(!signal.aborted){
   const status=await chip.evaluate(el=>{
    if(el.hidden)return 'Room closed or pairing ended.';
    if(el.dataset.state==='ready')return 'Ready. Keep this computer awake and connected.';
    if(el.dataset.state==='online')return 'Online. Waiting for visitors.';
    const words=el.textContent;
    if(words.includes('Checking connection'))return 'Checking connection…';
    if(words.includes('Offline'))return 'Offline. Waiting for a connection.';
    if(words.includes('Sharing paused'))return 'Sharing paused.';
    if(words.includes('Check saved files'))return 'Could not verify stored files.';
    return words.match(/Saving \d+ of \d+/)?.[0]||'Checking the saved copy…';
   });
   if(status!==previous)log(status);
   if(status==='Room closed or pairing ended.')return;
   previous=status;
   await wait(2000,undefined,{signal});
  }
 }catch(error){if(!signal.aborted)throw error;}
 finally{signal.removeEventListener('abort',stop);await context.close().catch(()=>{});}
}

if(import.meta.main){
 const args=process.argv.slice(2);
 if(args.includes('--help')||args.some(value=>value!=='--chromium')){
  console.log('npm run keep:device [-- --chromium]\nUse Chrome or choose Playwright Chromium. Paste a pairing link only at the hidden prompt.\nLeave this command running. Ctrl+C stops sharing. Run it again to resume.');
  if(!args.includes('--help'))process.exitCode=1;
 }else{
  const controller=new AbortController();
  for(const name of ['SIGINT','SIGTERM'])process.once(name,()=>controller.abort());
  process.umask(0o077);
  try{
   await runKeeper({root:join(homedir(),'.sameend-paired-device'),signal:controller.signal,channel:args.length?'chromium':'chrome'});
  }catch(error){
   if(!controller.signal.aborted){
    console.error(error instanceof Advice?error.message:'Could not keep the room. Check the browser installation, connection and private profile.');
    process.exitCode=1;
   }
  }
 }
}
