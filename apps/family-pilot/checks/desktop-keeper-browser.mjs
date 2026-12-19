// Exercise the packaged desktop window with an isolated profile. Never use the owner's regular data.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,readFile,realpath} from 'node:fs/promises';
import {isAbsolute,join} from 'node:path';
import {_electron} from 'playwright';

export function desktopKeeper({profile,binary,previous,state}){
 assert(isAbsolute(binary)&&(!previous||isAbsolute(previous)));
 const userData=join(profile,'profile');
 const launches=state.desktop=[];
 let app;

 async function start(base){
  assert(!app);
  const upgrading=previous&&!launches.length;
  const args=['--user-data-dir='+userData,'--use-mock-keychain'];
  if(!state.release)args.push('--keeper-local-test','--allow-loopback-in-peer-connection','--disable-features=WebRtcHideLocalIpsWithMdns');
  if(!launches.length)await mkdir(userData,{mode:0o700});
  app=await _electron.launch({executablePath:upgrading?previous:binary,args,env:{...process.env,SAME_END_URL:base}});
  const page=await app.firstWindow();
  page.setDefaultTimeout(25000);
  const info=await app.evaluate(({app})=>({version:app.getVersion(),electron:process.versions.electron,
   packaged:app.isPackaged,profile:app.getPath('userData')}));
  assert(info.packaged);
  assert.equal(await realpath(info.profile),await realpath(userData));
  const expected=JSON.parse(await readFile(new URL('../../room-keeper/package.json',import.meta.url),'utf8'));
  if(upgrading)assert.notEqual(info.version,expected.version);
  else{
   assert.equal(info.version,expected.version);
   assert.equal(info.electron,expected.devDependencies.electron);
  }
  await page.waitForFunction(()=>typeof window.sameEndKeeper?.readPage==='function'&&!!document.querySelector('#lasting-pages'));
  assert.equal(new URL(page.url()).origin,new URL(base).origin);
  assert.equal(await page.evaluate(()=>typeof window.require),'undefined');
  if(state.release)assert.equal(await page.getAttribute('meta[name=same-end-source-commit]','content'),state.release);

  // The window has already navigated. Hash the actual loaded script instead of fetching another copy.
  const client=await page.context().newCDPSession(page);
  try{
   const scripts=[];
   client.on('Debugger.scriptParsed',({url,scriptId})=>{
    if(url.startsWith(base)&&/^app(?:-[a-f0-9]{16})?\.js$/.test(url.slice(base.length)))scripts.push(scriptId);
   });
   await client.send('Debugger.enable');
   assert.equal(scripts.length,1);
   const {scriptSource}=await client.send('Debugger.getScriptSource',{scriptId:scripts[0]});
   assert.equal(createHash('sha256').update(scriptSource).digest('hex'),state.bundle);
  }finally{await client.detach();}
  launches.push({version:info.version,electron:info.electron,isolated:true,packaged:true,bundleVerified:true});
  return page;
 }

 async function attach(page,url){
  await page.locator('button[data-view-target="entry"]').first().click();
  await page.click('#lasting-pages > summary');
  await page.fill('#keeper-invitation',url);
  await page.click('#keeper-attach');
 }

 async function hideAndVerify(page,room){
  const copy=await page.evaluate(async id=>{
   const store=window.sameEndKeeper,manifest=await store.readPage(id);
   if(!manifest)return;
   const hashes=new Set();
   for(const entry of manifest.entries){
    if(!await store.readPost(id,entry.id))return;
    for(const hash of entry.assets??[])hashes.add(hash);
   }
   for(const hash of hashes)if(!await store.hasContent(id,hash))return;
   return {posts:manifest.entries.length,assets:hashes.size};
  },room);
  assert.equal(copy?.posts,4);
  assert(copy.assets>=2);
  // Use the ordinary close action. The tray must keep this same renderer alive.
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].close());
  assert(await app.evaluate(({BrowserWindow})=>{
   const [window]=BrowserWindow.getAllWindows();
   return !!window&&!window.isVisible()&&!window.webContents.isDestroyed();
  }));
  Object.assign(launches.at(-1),{...copy,hidden:true});
 }
 async function stop(){
  if(!app)return;
  await app.close();
  app=undefined;
 }
 return {start,attach,hideAndVerify,stop};
}
