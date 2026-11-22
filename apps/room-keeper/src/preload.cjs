const { contextBridge, ipcRenderer } = require("electron");
if (process.isMainFrame) {
  const invoke = method => (...args) => ipcRenderer.invoke("keeper:" + method, ...args);
  contextBridge.exposeInMainWorld("sameEndKeeper", Object.freeze({
    status: invoke("status"), setBudget: invoke("setBudget"),
    readPage: invoke("readPage"), readPost: invoke("readPost"), readAsset: invoke("readAsset"),
    prepareReplica: invoke("prepareReplica"), hasContent: invoke("hasContent"), putReplicaContent: invoke("putReplicaContent"),
    putAsset: invoke("putAsset"), discardStaged: invoke("discardStaged"), planPage: invoke("planPage"), commitPage: invoke("commitPage"),
  }));
}
