import { execFile } from 'node:child_process';
import { join } from 'node:path';

/**
 * True when this app has administrator or system rights. A script would get the same rights, so then none is
 * run. When Windows gives no clear answer, the answer is yes, to be on the safe side.
 */
export function isElevated(): Promise<boolean> {
  if (process.platform !== 'win32') return Promise.resolve(process.getuid?.() === 0);
  const whoami = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'whoami.exe');
  return new Promise((resolve) => {
    execFile(whoami, ['/groups', '/fo', 'csv', '/nh'], { windowsHide: true, timeout: 10_000 }, (err, output) => resolve(err !== null || levelIsHigh(output)));
  });
}

/** Windows lists the rights of a program as a group: 8192 is a normal one, 12288 and above an administrator. */
export function levelIsHigh(groups: string): boolean {
  const level = /S-1-16-(\d+)/.exec(groups);
  return !level || Number(level[1]) >= 12_288;
}
