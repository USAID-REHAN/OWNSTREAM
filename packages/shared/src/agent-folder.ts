/**
 * The only folder on a PC that an agent task may touch. It is fixed in the program on purpose: neither the
 * website, the server, the model nor a setting can choose another one. The host app enforces it.
 */
export const AGENT_FOLDER = 'D:\\OWNSTREAM-LINKWORK';

/** Exactly this folder: not one above it, below it, or with a longer name. Windows ignores upper and lower case. */
export function isAgentFolder(folder: string): boolean {
  return folder.replace(/\\$/, '').toLowerCase() === AGENT_FOLDER.toLowerCase();
}
