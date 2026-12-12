import { AGENT_TOOLS, AgentTool } from '@ownstream/shared';
import type { ModelToolCall, OllamaTool } from '../ollama';
import type { ApprovedScript } from './scripts';

/** Describes the allowed tools to the model. Tools the task does not allow are not mentioned at all. */
export function describeTools(allowed: readonly AgentTool[], scripts: readonly ApprovedScript[]): OllamaTool[] {
  const path = (description: string) => ({ type: 'string', description });
  const all: Record<AgentTool, OllamaTool> = {
    list_files: tool('list_files', 'List the files and folders in the workspace folder, or in one folder inside it.', {
      path: path('Folder inside the workspace, such as "reports". Leave it out for the workspace folder itself.'),
    }),
    read_file: tool('read_file', 'Read a text file in the workspace folder.', { path: path('File inside the workspace, such as "notes/today.md".') }, ['path']),
    write_note: tool(
      'write_note',
      'Create or replace a .md or .txt file in the workspace folder. The user has to approve it first.',
      { path: path('File inside the workspace, ending in .md or .txt.'), content: { type: 'string', description: 'The complete text of the file.' } },
      ['path', 'content'],
    ),
    run_script: tool(
      'run_script',
      `Run one approved script in the workspace folder. The user has to approve it first. Scripts: ${scripts
        .map((s) => `${s.name} (${s.description || 'no description'})`)
        .join('; ')}`,
      { name: { type: 'string', enum: scripts.map((s) => s.name), description: 'Name of the script.' } },
      ['name'],
    ),
  };
  return AGENT_TOOLS.filter((name) => allowed.includes(name) && (name !== 'run_script' || scripts.length > 0)).map((name) => all[name]);
}

function tool(name: AgentTool, description: string, properties: object, required: string[] = []): OllamaTool {
  return { type: 'function', function: { name, description, parameters: { type: 'object', properties, required } } };
}

/**
 * Small models sometimes print a tool call as JSON text instead of using the tool format. This finds
 * such calls: alone, in a code block, in <tool_call> tags, or one after another.
 */
export function toolCallsInText(text: string): ModelToolCall[] {
  const calls: ModelToolCall[] = [];
  for (let start = text.search(/[[{]/); start >= 0 && start < text.length; ) {
    const end = endOfJson(text, start);
    const value = end > 0 ? tryJson(text.slice(start, end)) : undefined;
    if (value === undefined) {
      const next = text.slice(start + 1).search(/[[{]/);
      start = next < 0 ? -1 : start + 1 + next;
      continue;
    }
    for (const item of Array.isArray(value) ? value : [value]) {
      const call = asToolCall(item);
      if (call) calls.push(call);
    }
    const next = text.slice(end).search(/[[{]/);
    start = next < 0 ? -1 : end + next;
  }
  return calls;
}

function asToolCall(value: unknown): ModelToolCall | null {
  if (typeof value !== 'object' || value === null) return null;
  const obj = value as Record<string, unknown>;
  if (typeof obj.function === 'object' && obj.function !== null) return asToolCall(obj.function);
  const name = obj.name ?? obj.tool ?? obj.function;
  if (typeof name !== 'string' || !(AGENT_TOOLS as readonly string[]).includes(name)) return null;
  return { name, arguments: obj.arguments ?? obj.parameters ?? obj.args ?? {} };
}

/** The position after the bracket that closes the one at start, or 0 when it is never closed. */
function endOfJson(text: string, start: number): number {
  let depth = 0;
  let inString = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (c === '\\') i += 1;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === '{' || c === '[') depth += 1;
    else if ((c === '}' || c === ']') && --depth === 0) return i + 1;
  }
  return 0;
}

function tryJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** Tool arguments as an object. Some models send them as a JSON string. */
export function readArguments(value: unknown): Record<string, unknown> {
  const parsed = typeof value === 'string' ? tryJson(value) : value;
  return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
}
