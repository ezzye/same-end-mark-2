import { dialog, shell } from "electron";
import { checkForUpdate, releases } from "./update-check.mjs";

let checking=false;
export async function checkFromTray(window,installed) {
  if(checking)return;
  checking=true;
  try{
    let message, url=releases;
    try{
      const update=await checkForUpdate(installed);
      message=update ? "Same End room keeper "+update.version+" is available." : "No newer keeper appeared in the recent official releases.";
      if(update)url=update.url;
    }catch{message="The keeper could not read the release list. You can open it in your browser.";}
    const {response}=await dialog.showMessageBox(window,{type:"info",title:"Room keeper updates",message,
      detail:"Installed version "+installed+". Downloads and signing information are on the official release page.",
      buttons:["Close","Open official releases"],defaultId:0,cancelId:0});
    if(response===1)await shell.openExternal(url);
  }finally{checking=false;}
}
