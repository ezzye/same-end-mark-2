import { writeFile } from "node:fs/promises";

/** Start-up check: load the page, read and bump a stored counter, write what happened, quit. */
export function report(app, window, file) {
  const finish = async result => {
    await writeFile(file, JSON.stringify(result), {flag:"wx",mode:0o600});
    app.exit(0);
  };
  window.webContents.once("did-fail-load", (_event, code, reason) => void finish({ loaded: false, code, reason }));
  window.webContents.once("did-finish-load", async () => {
    try {
    const page = await window.webContents.executeJavaScript(`(async () => {
      const visits = Number(localStorage.getItem("keeper-smoke") || 0) + 1;
      localStorage.setItem("keeper-smoke", String(visits));
      return { visits, proof: await window.smokeProof, title: document.title, node: typeof require, rtc: typeof RTCPeerConnection, capture: typeof navigator.mediaDevices?.getDisplayMedia, storage: typeof indexedDB };
    })()`);
    void finish({ loaded: true, url: window.webContents.getURL(), ...page });
    } catch (error) { void finish({loaded:false,reason:error.message}); }
  });
}
