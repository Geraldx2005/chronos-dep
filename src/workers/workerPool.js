// Generic promise-based pool for dedicated Web Workers.
// Dispatches tasks round-robin to whichever worker is free, queues the rest.

export class WorkerPool {
  constructor(createWorker, size) {
    this.size = Math.max(1, size);
    this.workers = Array.from({ length: this.size }, () => {
      const worker = createWorker();
      worker.busy = false;
      worker.onmessage = (e) => this._handleMessage(worker, e);
      worker.onerror = (e) => this._handleError(worker, e);
      return worker;
    });
    this.pending = new Map(); // id -> { resolve, reject }
    this.queue = []; // { id, payload, transfer }
    this.nextId = 0;
  }

  _handleMessage(worker, e) {
    const { id, error, result } = e.data;
    const task = this.pending.get(id);
    worker.busy = false;

    if (task) {
      this.pending.delete(id);
      if (error) task.reject(new Error(error));
      else task.resolve(result);
    }

    this._dispatchNext(worker);
  }

  _handleError(worker, e) {
    worker.busy = false;
    // Reject every task currently in flight — we can't tell which one failed.
    for (const [id, task] of this.pending) {
      task.reject(e.error || new Error(e.message || "Worker error"));
      this.pending.delete(id);
    }
    this._dispatchNext(worker);
  }

  _dispatchNext(worker) {
    if (worker.busy || this.queue.length === 0) return;
    const { id, payload, transfer } = this.queue.shift();
    worker.busy = true;
    worker.postMessage({ id, payload }, transfer || []);
  }

  run(payload, transfer) {
    const id = this.nextId++;

    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.queue.push({ id, payload, transfer });

      const idleWorker = this.workers.find((w) => !w.busy);
      if (idleWorker) this._dispatchNext(idleWorker);
    });
  }

  destroy() {
    for (const worker of this.workers) worker.terminate();
    for (const [, task] of this.pending) {
      task.reject(new Error("Worker pool destroyed"));
    }
    this.pending.clear();
    this.queue = [];
  }
}
