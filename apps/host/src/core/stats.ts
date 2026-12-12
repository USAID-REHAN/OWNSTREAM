import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { freemem, totalmem } from 'node:os';
import { join } from 'node:path';
import si from 'systeminformation';

export interface SystemStats {
  cpu: number;
  /** Null when this PC has no graphics card that reports its load. */
  gpu: number | null;
  ram: number;
}

export interface StatsSource {
  read(): Promise<SystemStats>;
}

const GPU_INTERVAL_MS = 20_000;
/** After this many failures in a row the card clearly does not report its load, so the app stops asking. */
const MAX_GPU_FAILURES = 3;

/**
 * CPU, memory and graphics card load for the heartbeat. It runs next to a game, so it has to be cheap:
 * systeminformation's graphics() blocks the app while it waits for nvidia-smi and its mem() starts a
 * PowerShell process every time, so only its CPU reading is used here.
 */
export class StatsReader implements StatsSource {
  private gpu: number | null = null;
  private gpuReadAt = 0;
  private gpuFailures = 0;

  constructor(private readonly readGpu: () => Promise<number | null> = nvidiaLoad) {}

  async read(): Promise<SystemStats> {
    this.refreshGpu();
    const cpu = await si.currentLoad().then((load) => load.currentLoad, () => 0);
    return { cpu: percent(cpu), gpu: this.gpu, ram: percent((1 - freemem() / totalmem()) * 100) };
  }

  /** Runs in the background; the heartbeat uses the last known value. */
  private refreshGpu(): void {
    if (this.gpuFailures >= MAX_GPU_FAILURES || Date.now() - this.gpuReadAt < GPU_INTERVAL_MS) return;
    this.gpuReadAt = Date.now();
    void this.readGpu().then(
      (load) => {
        this.gpuFailures = load === null ? this.gpuFailures + 1 : 0;
        this.gpu = load === null ? null : percent(load);
      },
      () => {
        this.gpuFailures += 1;
        this.gpu = null;
      },
    );
  }
}

/** The server refuses a heartbeat with a number outside 0 to 100. */
export function percent(value: number): number {
  return Number.isFinite(value) ? Math.round(Math.min(100, Math.max(0, value)) * 10) / 10 : 0;
}

/** Only NVIDIA drivers come with a tool that reports the load; other cards give null. */
function nvidiaLoad(): Promise<number | null> {
  const installed = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'nvidia-smi.exe');
  if (process.platform === 'win32' && !existsSync(installed)) return Promise.resolve(null);
  const tool = process.platform === 'win32' ? installed : 'nvidia-smi';
  return new Promise((resolve) => {
    execFile(
      tool,
      ['--query-gpu=utilization.gpu', '--format=csv,noheader,nounits'],
      { timeout: 8_000, windowsHide: true },
      (err, stdout) => {
        const loads = String(stdout).split(/\r?\n/).map((line) => line.trim()).filter((line) => /^\d+$/.test(line)).map(Number);
        resolve(err || loads.length === 0 ? null : Math.max(...loads));
      },
    );
  });
}
