import type { LaunchType } from './enums';

/**
 * Checks that a launch target matches its launch type (Implementation Plan section 10.7).
 * The server checks it when a game is saved and again before a session; the host app checks it once
 * more before it starts anything.
 * Returns an error message, or null when the target is valid.
 */
export function launchTargetError(launch: LaunchType, target: string): string | null {
  if (target.length > 500) return 'launchTarget must be at most 500 characters';
  if (hasControlCharacters(target)) return 'launchTarget must be on one line, without control characters';

  switch (launch) {
    case 'steam':
      return /^steam:\/\/rungameid\/\d{1,10}$/.test(target)
        ? null
        : 'A Steam game needs steam://rungameid/APP_ID (the number from its Steam store page)';
    case 'epic':
      return EPIC_LINK.test(target) ? null : 'An Epic game needs a com.epicgames.launcher://apps/... link';
    case 'exe':
      return isProgram(target) ? null : 'An exe game needs a full Windows path ending in .exe, such as C:\\Games\\Mafia\\game.exe';
    case 'command':
      return gameProgram(launch, target) ? null : 'A command can only be the program of a game with its options, such as "C:\\Games\\Mafia\\game.exe" -fullscreen';
  }
}

/**
 * A program in quotes, with or without start in front, and its options. Characters that would let the command
 * line of Windows run a second program are left out.
 */
const COMMAND = /^(?:start "" )?"([^"]+)"(?: [^&|<>^%!]*)?$/i;

/** The file that an exe or command target starts, or null when the target is not allowed or is a store link. */
export function gameProgram(launch: LaunchType, target: string): string | null {
  const program = launch === 'exe' ? target : launch === 'command' ? COMMAND.exec(target.trim())?.[1] : undefined;
  return program !== undefined && isProgram(program) ? program : null;
}

/** Line breaks, tabs and other invisible control characters. */
export function hasControlCharacters(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 32 || code === 127) return true;
  }
  return false;
}

const EPIC_LINK = /^com\.epicgames\.launcher:\/\/apps\/[A-Za-z0-9%:._-]+(\?action=launch(&silent=true)?)?$/;

/** A full Windows path such as C:\Games\Mafia\game.exe, with no ".." parts. */
function isProgram(target: string): boolean {
  if (!/^[A-Za-z]:\\/.test(target)) return false;
  const parts = target.slice(3).split('\\');
  if (parts.some((p) => p === '' || p === '.' || p === '..' || /[<>:"/|?*]/.test(p))) return false;
  return target.toLowerCase().endsWith('.exe');
}
