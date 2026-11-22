import { parentPort, workerData } from "node:worker_threads";
import { openRepository } from "./repository.mjs";

const authority = await import(workerData.authority);
const repo = await openRepository(workerData.directory,authority);
let tail = Promise.resolve();
parentPort.on("message", ({ id, method, args }) => {
  tail = tail.then(async () => {
    try { parentPort.postMessage({ id, value: await repo[method](...args) }); }
    catch (error) { parentPort.postMessage({ id, error: error.message }); }
  });
});
