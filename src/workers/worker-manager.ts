import { ConversionJob, ConversionResult, SupportedInputFormat, SupportedOutputFormat, EncodeOptions } from '../types';

interface PendingJob {
  resolve: (value: ArrayBuffer) => void;
  reject: (reason: any) => void;
  job: ConversionJob;
}

class WorkerManager {
  private workers: Worker[] = [];
  private activeJobs = new Map<string, PendingJob>();
  private jobQueue: ConversionJob[] = [];
  private maxWorkers = 1;
  private workerIndex = 0;

  constructor() {
    // Hardware concurrency fallback to 4. Max worker pool capped at 4 to prevent browser OOM.
    const concurrency = typeof navigator !== 'undefined' ? (navigator.hardwareConcurrency || 4) : 4;
    this.maxWorkers = Math.max(1, Math.min(concurrency, 4));
  }

  /**
   * Initializes the worker pool.
   */
  private initWorkers() {
    if (this.workers.length > 0) return;

    for (let i = 0; i < this.maxWorkers; i++) {
      // Vite native worker instantiation using ESM modules
      const worker = new Worker(
        new URL('./conversion-worker.ts', import.meta.url),
        { type: 'module' }
      );

      worker.onmessage = (e: MessageEvent<ConversionResult>) => {
        this.handleWorkerResponse(e.data);
      };

      worker.onerror = (err) => {
        console.error(`Worker #${i} kritik hata:`, err);
        // Clean up any active job on this worker
        this.recoverFromWorkerCrash(worker);
      };

      this.workers.push(worker);
    }
  }

  /**
   * Queues an image conversion job and returns a Promise.
   */
  public convertImage(
    inputBuffer: ArrayBuffer,
    inputFormat: SupportedInputFormat,
    outputFormat: SupportedOutputFormat,
    options: EncodeOptions
  ): Promise<ArrayBuffer> {
    this.initWorkers();

    const jobId = Math.random().toString(36).substring(2, 15);
    const job: ConversionJob = {
      id: jobId,
      inputBuffer,
      inputFormat,
      outputFormat,
      options
    };

    return new Promise<ArrayBuffer>((resolve, reject) => {
      this.activeJobs.set(jobId, { resolve, reject, job });
      this.jobQueue.push(job);
      this.processQueue();
    });
  }

  /**
   * Assigns queued jobs to idle workers.
   */
  private processQueue() {
    if (this.jobQueue.length === 0) return;

    // Find an idle worker (we distribute round-robin across the pool)
    for (let i = 0; i < this.workers.length; i++) {
      const idx = (this.workerIndex + i) % this.workers.length;
      
      // If we have jobs, check if this worker can take it
      // In this basic round-robin, we send the message.
      // Workers execute jobs asynchronously and run one task at a time.
      const job = this.jobQueue.shift();
      if (!job) break;

      this.workerIndex = (idx + 1) % this.workers.length;
      const worker = this.workers[idx];

      // Transfer the buffer to avoid memory copies (Transferable Objects)
      worker.postMessage(job, [job.inputBuffer]);
      
      // If queue is empty, exit early
      if (this.jobQueue.length === 0) break;
    }
  }

  /**
   * Handles a success or failure response from a worker.
   */
  private handleWorkerResponse(response: ConversionResult) {
    const pending = this.activeJobs.get(response.id);
    if (!pending) return;

    this.activeJobs.delete(response.id);

    if (response.success && response.outputBuffer) {
      pending.resolve(response.outputBuffer);
    } else {
      pending.reject(new Error(response.error || 'Dönüşüm bilinmeyen bir sebeple başarısız oldu.'));
    }

    // Attempt to process next item in queue
    this.processQueue();
  }

  /**
   * Recovers active jobs if a worker crashes.
   */
  private recoverFromWorkerCrash(failedWorker: Worker) {
    // Re-create the crashed worker to keep the pool size stable
    const idx = this.workers.indexOf(failedWorker);
    if (idx !== -1) {
      failedWorker.terminate();
      
      const newWorker = new Worker(
        new URL('./conversion-worker.ts', import.meta.url),
        { type: 'module' }
      );
      
      newWorker.onmessage = (e: MessageEvent<ConversionResult>) => {
        this.handleWorkerResponse(e.data);
      };
      
      newWorker.onerror = (err) => {
        console.error('Yeni oluşturulan worker hatası:', err);
        this.recoverFromWorkerCrash(newWorker);
      };

      this.workers[idx] = newWorker;
    }

    // Fail all active jobs since we don't track which job was on which worker
    // A robust scheduler would track mapping, but for our scale, we notify and let the user retry
    for (const [id, pending] of this.activeJobs.entries()) {
      pending.reject(new Error('İşlem sırasında web worker çöktü. Lütfen tekrar deneyin.'));
      this.activeJobs.delete(id);
    }

    this.jobQueue = []; // clear queue
  }

  /**
   * Terminates all worker threads and frees up memory.
   */
  public destroy() {
    for (const worker of this.workers) {
      worker.terminate();
    }
    this.workers = [];
    this.activeJobs.clear();
    this.jobQueue = [];
  }
}

export const workerManager = new WorkerManager();
