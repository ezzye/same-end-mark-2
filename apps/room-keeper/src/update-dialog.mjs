import { dialog, shell } from "electron";
import { checkForUpdate, site } from "./update-check.mjs";

let checking=false;
export async function checkFromTray(window,installed) {
  if(checking)return;
  checking=true;
  try{
    let message, url=site;
    try{
      const update=await checkForUpdate(installed);
      message=update ? "Same End room keeper "+update.version+" is available." : "This is the newest keeper.";
    }catch{message="The keeper could not check for a newer version. Same End’s Home shows the current download.";}
    const {response}=await dialog.showMessageBox(window,{type:"info",title:"Room keeper updates",message,
      detail:"Installed version "+installed+". The download, its checksum and how it is signed are on Home at sameend.com.",
      buttons:["Close","Open Same End"],defaultId:0,cancelId:0});
    if(response===1)await shell.openExternal(url);
  }finally{checking=false;}
}
