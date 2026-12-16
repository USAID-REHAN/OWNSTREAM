import { win32 } from 'node:path';

const PLAIN_FOLDERS = /^(bin|binaries|win(dows)?|win32|win64|x64|x86|pc|game|games|release|shipping|retail|app|program files( \(x86\))?|common|steamapps)$/i;

/** "GTA IV - Complete Edition [FitGirl Repack]" becomes "GTA IV - Complete Edition". */
export function cleanTitle(name: string): string {
  const title = name
    .replace(/\[[^\]]*\]|\{[^}]*\}/g, ' ')
    .replace(/\((?!(19|20)\d\d\))[^)]*\)/g, ' ')
    .replace(/[_.]+/g, ' ')
    .replace(/\bv ?\d+( \d+)*\b/gi, ' ')
    .replace(/\s+-\s+(shortcut|copy)$/i, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s-]+|[\s-]+$/g, '');
  return title.slice(0, 100) || name.slice(0, 100);
}

/** "MafiaDefinitiveEdition-Win64-Shipping.exe" becomes "Mafia Definitive Edition". */
export function titleOfFile(path: string): string {
  const name = win32.basename(path).replace(/\.[^.]+$/, '');
  const words = name
    .replace(/[-_ ]?(win(32|64|dows)?|x64|x86|shipping|dx1[12]|vulkan|launcher)(?=$|[-_ ])/gi, ' ')
    .replace(/([a-z])([A-Z0-9])/g, '$1 $2');
  return cleanTitle(words.trim() || name);
}

/** The folder of a game is mostly named after it, while its program can be called "game.exe". */
export function titleOfProgram(path: string): string {
  const folders = win32.dirname(path).split('\\').slice(1).reverse();
  const folder = folders.slice(0, 4).find((name) => name && !PLAIN_FOLDERS.test(name));
  return folder ? cleanTitle(folder) : titleOfFile(path);
}
