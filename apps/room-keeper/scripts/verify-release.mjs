import { verifyKeeperInstaller } from "./verify-nsis.mjs";
import { execFileSync } from "node:child_process";
import { realpathSync, statSync } from "node:fs";
import { resolve } from "node:path";

const [appPath,installerPath]=process.argv.slice(2);
if(!appPath||!installerPath)throw Error("Pass the packaged app and its installer.");
const app=realpathSync(resolve(appPath)),installer=realpathSync(resolve(installerPath));
if(process.platform==="darwin"){
  const team=process.env.APPLE_TEAM_ID;
  if(!/^[A-Z0-9]{10}$/.test(team??""))throw Error("Provide the expected APPLE_TEAM_ID of Unsigned Media Ltd.");
  if(!app.endsWith(".app")||!installer.endsWith(".dmg")||!statSync(app).isDirectory())throw Error("Expected a Mac app and DMG.");
  execFileSync("codesign",["--verify","--strict","--deep","-R",'anchor apple generic and certificate leaf[subject.OU] = "'+team+'"',app],{stdio:"inherit"});
  execFileSync("codesign",["--verify","--strict","-R",'anchor apple generic and certificate leaf[subject.OU] = "'+team+'"',installer],{stdio:"inherit"});
  execFileSync("spctl",["--assess","--type","execute",app],{stdio:"inherit"});
  for(const file of [app,installer])execFileSync("xcrun",["stapler","validate",file],{stdio:"inherit"});
}else if(process.platform==="win32"){
  console.log("Windows keeper installer integrity", await verifyKeeperInstaller(installer));
  const thumbprint=process.env.KEEPER_PUBLISHER_THUMBPRINT;
  if(!/^[0-9a-f]{40}$/i.test(thumbprint??""))throw Error("Provide the expected Unsigned Media Ltd publisher certificate thumbprint.");
  const check="$ErrorActionPreference='Stop'; $s=Get-AuthenticodeSignature -LiteralPath $env:KEEPER_SIGNED_FILE; if ($s.Status -ne 'Valid' -or $s.SignerCertificate.Thumbprint -ne $env:KEEPER_PUBLISHER_THUMBPRINT) {throw 'Publisher signature did not verify'}";
  for(const file of [app,installer])execFileSync("powershell.exe",["-NoProfile","-NonInteractive","-Command",check],{stdio:"inherit",env:{...process.env,KEEPER_SIGNED_FILE:file}});
}else throw Error("Run the release check on its target operating system.");
