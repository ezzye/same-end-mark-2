import { Worker } from "node:worker_threads";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { sameSite } from "./policy.mjs";

export function ownerFrame(event, window, home) {
  return Boolean(window && event.sender === window.webContents && event.senderFrame &&
    event.senderFrame === window.webContents.mainFrame && sameSite(event.senderFrame.url,home));
}

export function attachBridge(app, ipc, getWindow, home) {
  const authority = app.isPackaged ? pathToFileURL(join(process.resourcesPath,"page-manifest.mjs")) :
    new URL("../../family-pilot/page-manifest.mjs",import.meta.url);
  const worker = new Worker(new URL("./worker.mjs",import.meta.url), { workerData: {
    directory: join(app.getPath("userData"),"kept-pages"), authority: authority.href,
  } });
  let serial = 0, failed = false;
  const pending = new Map();
  worker.on("message", ({id,value,error}) => {
    const result = pending.get(id);
    if (!result) return;
    pending.delete(id);
    if (error) result.reject(Error(error));
    else result.resolve(value);
  });
  const stop = () => {
    failed = true;
    for (const {reject} of pending.values()) reject(Error("The keeper could not open room storage."));
    pending.clear();
  };
  worker.on("error", error => { console.error("Room storage failed:", error.message); stop(); });
  worker.on("exit",stop);
  for (const method of ["status","setBudget","readPage","readPost","readAsset","putAsset","discardStaged","purgeRoom","prepareReplica","hasContent","heldContent","putReplicaContent","planPage","commitPage"]) {
    ipc.handle("keeper:"+method, (event,...args) => {
      if (!ownerFrame(event,getWindow(),home)) throw Error("Only the keeper window can open room storage.");
      if (failed || pending.size >= 16) throw Error("Room storage is unavailable or busy.");
      return new Promise((resolve,reject) => {
        const id = ++serial;
        pending.set(id,{resolve,reject});
        try { worker.postMessage({id,method,args}); }
        catch (error) { pending.delete(id); reject(error); }
      });
    });
  }
  app.once("will-quit", () => { void worker.terminate(); });
}
