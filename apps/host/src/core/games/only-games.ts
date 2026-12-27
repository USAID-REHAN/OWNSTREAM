import { gameProgram, LaunchType } from '@ownstream/shared';
import { win32 } from 'node:path';

/** Programs that can start any other program. Even a copy of one in a games folder is no game. */
const NEVER_A_GAME = /^(cmd|powershell|powershell_ise|pwsh|wt|wscript|cscript|mshta|rundll32|regsvr32|msiexec|explorer|taskmgr|regedit|reg|schtasks|conhost|bash|wsl)\.exe$/i;

/**
 * The website may start games and nothing else on this PC. No list of forbidden programs could be complete, so it
 * is the other way round: a program counts as a game only inside a folder of games. Steam and Epic links can only
 * open something in those two stores. Returns the reason in plain words why it is not a game, or null.
 */
export function notAGame(launch: LaunchType, target: string, folders: readonly string[], realPath: (path: string) => string | null): string | null {
  if (launch === 'steam' || launch === 'epic') return null;
  const program = gameProgram(launch, target);
  // Links are followed, so a link in a games folder cannot lead to another program.
  const real = program && realPath(program);
  if (!real) return 'The file of this game does not exist on the PC. Check its path in the library';
  if ([program, real].some((path) => NEVER_A_GAME.test(win32.basename(path)))) return 'This is a tool of Windows, not a game, so Ownstream does not start it';
  const inside = folders.filter(canHoldGames).some((folder) => {
    const place = realPath(folder);
    return place !== null && canHoldGames(place) && isBelow(real, place);
  });
  return inside ? null : 'Ownstream starts only games. This program is not in a folder of games. If it is a game, add its folder in Settings, Game folders';
}

/** A whole drive or a folder of Windows holds everything, so it would let every program through. */
export function canHoldGames(folder: string): boolean {
  if (!/^[A-Za-z]:\\/.test(folder)) return false;
  const [first, ...rest] = win32.normalize(folder).slice(3).toLowerCase().split('\\').filter(Boolean);
  if (!first || ['windows', '$recycle.bin', 'system volume information', 'recovery'].includes(first)) return false;
  // Folders in these can belong to one game, but they themselves hold all programs.
  if (['program files', 'program files (x86)', 'programdata'].includes(first)) return rest.length > 0 && !rest[0].startsWith('windows') && rest[0] !== 'microsoft';
  if (first === 'users') return rest.length > 1 && !rest.includes('appdata');
  return true;
}

function isBelow(path: string, folder: string): boolean {
  const way = win32.relative(folder, path);
  return way !== '' && !way.startsWith('..') && !win32.isAbsolute(way);
}
