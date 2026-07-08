// Lazily-created, page-lifetime worker pools for the generation pipeline.
import { WorkerPool } from "./workerPool";

const hwConcurrency =
  typeof navigator !== "undefined" && navigator.hardwareConcurrency
    ? navigator.hardwareConcurrency
    : 4;

let qrPool = null;
let renderPool = null;
let mergePool = null;

export function getQrPool() {
  if (!qrPool) {
    qrPool = new WorkerPool(
      () => new Worker(new URL("./qrWorker.js", import.meta.url), { type: "module" }),
      Math.min(8, Math.max(2, hwConcurrency))
    );
  }
  return qrPool;
}

export function getRenderPool() {
  if (!renderPool) {
    renderPool = new WorkerPool(
      () => new Worker(new URL("./pdfRenderWorker.js", import.meta.url), { type: "module" }),
      Math.min(4, Math.max(2, hwConcurrency))
    );
  }
  return renderPool;
}

export function getMergePool() {
  if (!mergePool) {
    // Merge/trim-marks is a single sequential final step — one worker is
    // enough, it just needs to be off the main thread.
    mergePool = new WorkerPool(
      () => new Worker(new URL("./pdfMergeWorker.js", import.meta.url), { type: "module" }),
      1
    );
  }
  return mergePool;
}
