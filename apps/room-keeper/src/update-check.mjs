// Installers and the note of the newest version live in Same End's own download bucket on S3.
export const downloads = "https://downloads.sameend.com/keeper/";
export const site = "https://www.sameend.com/";
const installerSuffix = { "darwin-arm64": "mac-arm64.dmg", "win32-x64": "win-x64.exe" };
const version = value => {
  const m=typeof value==="string" && /^(0|[1-9]\d{0,6})\.(0|[1-9]\d{0,6})\.(0|[1-9]\d{0,6})$/.exec(value);
  return m ? m.slice(1).map(Number) : null;
};
const compare=(a,b)=>a[0]-b[0] || a[1]-b[1] || a[2]-b[2];
/**
 * `latest.json` names one version and the installers uploaded for it:
 * {"version":"0.1.2","installers":{"darwin-arm64":{"file":"Same-End-Room-Keeper-0.1.2-mac-arm64.dmg","sha256":"…"}}}
 */
export function newestKeeper(latest,installed,platform=process.platform,arch=process.arch) {
  const current=version(installed), offered=version(latest?.version);
  if(!current || !offered)throw Error("Invalid release information.");
  const key=`${platform}-${arch}`, suffix=installerSuffix[key], installer=latest.installers?.[key];
  if(!suffix || !installer || compare(offered,current)<=0)return null;
  if(installer.file!==`Same-End-Room-Keeper-${latest.version}-${suffix}` || !/^[a-f0-9]{64}$/.test(installer.sha256))return null;
  return {version:latest.version,url:downloads+installer.file,sha256:installer.sha256};
}
export async function checkForUpdate(installed,fetcher=fetch){
  const res=await fetcher(downloads+"latest.json",{credentials:"omit",redirect:"error",cache:"no-store",signal:AbortSignal.timeout(7000)});
  if(!res.ok)throw Error("The release note is unavailable.");
  const reader=res.body.getReader(),chunks=[];let total=0;
  try{
    for(;;){const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>64*1024)throw Error("Release note too large.");chunks.push(value);}
  }finally{await reader.cancel().catch(()=>{});}
  return newestKeeper(JSON.parse(Buffer.concat(chunks).toString("utf8")),installed);
}
