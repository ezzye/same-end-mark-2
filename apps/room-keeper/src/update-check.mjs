// Release assets live in the public distribution repository.
export const releases = "https://github.com/ezzye/same-end/releases";
const api = "https://api.github.com/repos/ezzye/same-end/releases?per_page=100";
const installerSuffix = { "darwin-arm64": "mac-arm64.dmg", "win32-x64": "win-x64.exe" };
const version = value => {
  const m=typeof value==="string" && /^(0|[1-9]\d{0,6})\.(0|[1-9]\d{0,6})\.(0|[1-9]\d{0,6})$/.exec(value);
  return m ? m.slice(1).map(Number) : null;
};
const compare=(a,b)=>a[0]-b[0] || a[1]-b[1] || a[2]-b[2];
export function newestKeeper(items,installed,platform=process.platform,arch=process.arch) {
  const current=version(installed);
  if(!current || !Array.isArray(items))throw Error("Invalid release information.");
  const suffix=installerSuffix[`${platform}-${arch}`];
  if(!suffix)return null;
  let best=current,tag=null;
  for(const item of items){
    if(item?.draft!==false || item?.prerelease!==false || typeof item.tag_name!=="string" || !item.tag_name.startsWith("keeper-v"))continue;
    const releaseVersion=item.tag_name.slice(8);
    const v=version(releaseVersion);
    if(!v || compare(v,best)<=0)continue;
    const name=`Same-End-Room-Keeper-${releaseVersion}-${suffix}`;
    if(Array.isArray(item.assets) && item.assets.some(asset=>asset?.state==="uploaded" && asset.name===name)) {
      best=v;
      tag=item.tag_name;
    }
  }
  return tag ? {version:best.join("."),url:releases+"/tag/"+tag} : null;
}
export async function checkForUpdate(installed,fetcher=fetch){
  const res=await fetcher(api,{headers:{Accept:"application/vnd.github+json"},credentials:"omit",redirect:"error",cache:"no-store",signal:AbortSignal.timeout(7000)});
  if(!res.ok)throw Error("The release list is unavailable.");
  const reader=res.body.getReader(),chunks=[];let total=0;
  try{
    for(;;){const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>2*1024*1024)throw Error("Release list too large.");chunks.push(value);}
  }finally{await reader.cancel().catch(()=>{});}
  return newestKeeper(JSON.parse(Buffer.concat(chunks).toString("utf8")),installed);
}
