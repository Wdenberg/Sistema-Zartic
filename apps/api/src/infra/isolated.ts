import { Worker } from 'node:worker_threads';

/**
 * Roda uma biblioteca numa thread à parte, com teto de memória e de tempo: um caso patológico derruba só a tarefa, e um
 * trabalho pesado não para as outras requisições.
 *
 * O código da thread é um texto CommonJS, para rodar igual em `tsx`, no Vitest e no `dist`. Ele lê `workerData` e
 * responde com um único `parentPort.postMessage`.
 */
export interface IsolatedLimits {
  memoryMb: number;
  timeoutMs: number;
}

export class IsolatedError extends Error {
  constructor(readonly problem: 'failed' | 'too_heavy', options?: ErrorOptions) {
    super(`isolated_${problem}`, options);
    this.name = 'IsolatedError';
  }
}

export function runIsolated<T>(code: string, workerData: unknown, { memoryMb, timeoutMs }: IsolatedLimits): Promise<T> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(code, {
      eval: true,
      // Nem o ambiente (segredos) nem as opções de linha de comando do processo chegam à thread.
      env: {},
      execArgv: [],
      workerData,
      resourceLimits: { maxOldGenerationSizeMb: memoryMb },
    });
    const finish = (action: () => void) => {
      clearTimeout(timer);
      void worker.terminate();
      action();
    };
    const timer = setTimeout(() => finish(() => reject(new IsolatedError('too_heavy'))), timeoutMs);
    worker.once('message', (result: T) => finish(() => resolve(result)));
    worker.once('error', (error) =>
      finish(() => reject(new IsolatedError((error as { code?: string }).code === 'ERR_WORKER_OUT_OF_MEMORY' || error instanceof RangeError ? 'too_heavy' : 'failed', { cause: error }))),
    );
    worker.once('exit', () => finish(() => reject(new IsolatedError('failed'))));
  });
}
