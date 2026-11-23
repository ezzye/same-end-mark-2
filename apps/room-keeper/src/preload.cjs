const { contextBridge, ipcRenderer } = require("electron");
if (process.isMainFrame) {
  const invoke = method => (...args) => ipcRenderer.invoke("keeper:" + method, ...args);
  contextBridge.exposeInMainWorld("sameEndKeeper", Object.freeze({
    status: invoke("status"), setBudget: invoke("setBudget"),
    readPage: invoke("readPage"), readPost: invoke("readPost"), readAsset: invoke("readAsset"),
    prepareReplica: invoke("prepareReplica"), hasContent: invoke("hasContent"), putReplicaContent: invoke("putReplicaContent"),
    heldContent: invoke("heldContent"),
    putAsset: invoke("putAsset"), discardStaged: invoke("discardStaged"), purgeRoom: invoke("purgeRoom"), planPage: invoke("planPage"), commitPage: invoke("commitPage"),
  }));
}
