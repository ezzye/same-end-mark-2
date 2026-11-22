if (process.platform !== "win32") {
  throw Error("Build the Windows NSIS installer on Windows so NSIS generates its own uninstaller.");
}
