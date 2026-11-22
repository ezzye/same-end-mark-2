import { app, BrowserWindow, Menu, Tray, ipcMain, nativeImage, session, shell } from "electron";
import { fileURLToPath } from "node:url";
import { smokeOutput, isolatedJourney } from "./smoke-profile.mjs";
import { checkFromTray } from "./update-dialog.mjs";
import { attachBridge } from "./bridge.mjs";
import { homeUrl, linkRoute, permitted } from "./policy.mjs";

const smoke = smokeOutput(process.argv);
const home = homeUrl(smoke || isolatedJourney(process.argv) || !app.isPackaged ? process.env.SAME_END_URL : undefined);
const startedHidden = process.argv.includes("--hidden");
let window, tray, quitting = false;

/** The room lives in this window. Closing it hides it; the room keeps serving until Quit. */
function openWindow() {
  window = new BrowserWindow({
    width: 1180,
    height: 860,
    show: !startedHidden && !smoke,
    title: "Same End",
    webPreferences: { preload: fileURLToPath(new URL("./preload.cjs", import.meta.url)), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false },
  });
  window.on("close", event => {
    if (quitting) return;
    event.preventDefault();
    window.hide();
  });
  const contents = window.webContents;
  contents.setWindowOpenHandler(({ url }) => {
    if (linkRoute(url, home) === "outside") void shell.openExternal(url);
    return { action: "deny" };
  });
  contents.on("will-navigate", (event, url) => {
    const route = linkRoute(url, home);
    if (route === "stay") return;
    event.preventDefault();
    if (route === "outside") void shell.openExternal(url);
  });
  void window.loadURL(home);
}

function guardPermissions() {
  const web = session.defaultSession;
  web.setPermissionRequestHandler((contents, permission, grant, details) =>
    grant(contents === window?.webContents && details.isMainFrame && permitted(permission, details.requestingUrl, home)));
  web.setPermissionCheckHandler((contents, permission, requester) =>
    contents === window?.webContents && permitted(permission, requester, home));
  web.setDisplayMediaRequestHandler((_request, grant) => grant({}));
}

function show() {
  window.show();
  window.focus();
}

function openTray() {
  const icon = nativeImage.createFromPath(fileURLToPath(new URL("../assets/tray.png", import.meta.url)));
  tray = new Tray(icon.resize({ width: 18, height: 18 }));
  tray.setToolTip("Same End is keeping your room open");
  const login = () => app.getLoginItemSettings().openAtLogin;
  const menu = () => Menu.buildFromTemplate([
    { label: "Open Same End", click: show },
    {
      label: "Start when I log in",
      type: "checkbox",
      checked: login(),
      click: item => {
        app.setLoginItemSettings({ openAtLogin: item.checked, args: ["--hidden"] });
        tray.setContextMenu(menu());
      },
    },
    { label: "Check for updates…", click: () => { void checkFromTray(window,app.getVersion()); } },
    { type: "separator" },
    { label: "Quit and close my room", click: () => { quitting = true; app.quit(); } },
  ]);
  tray.setContextMenu(menu());
  tray.on("click", show);
}

async function start() {
  const check = smoke ? (await import("./smoke.mjs")).report : undefined;
  await app.whenReady();
  attachBridge(app,ipcMain,() => window,home);
  guardPermissions();
  openWindow();
  if (check) check(app, window, smoke);
  else openTray();
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", show);
  app.on("before-quit", () => { quitting = true; });
  app.on("window-all-closed", () => {});
  void start();
}
