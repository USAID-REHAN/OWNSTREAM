/**
 * Talks to Ollama on this PC (Implementation Plan section 12.1). The model runs here, so questions and
 * answers never leave the PC in readable form.
 */

export interface OllamaMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  tool_calls?: { function: { name: string; arguments: Record<string, unknown> } }[];
  tool_name?: string;
}

export interface OllamaTool {
  type: 'function';
  function: { name: string; description: string; parameters: object };
}

export interface OllamaOptions {
  temperature?: number;
  num_ctx?: number;
}

export interface ModelToolCall {
  name: string;
  arguments: unknown;
}

export type OllamaErrorKind = 'not_running' | 'model_missing' | 'memory' | 'other';

export class OllamaError extends Error {
  constructor(
    readonly kind: OllamaErrorKind,
    message: string,
  ) {
    super(message);
  }
}

type Json = Record<string, unknown>;

const STATUS_TIMEOUT_MS = 3_000;
const UNLOAD_TIMEOUT_MS = 10_000;

export class OllamaClient {
  constructor(private readonly url: string) {}

  /** Names of the installed models. */
  async models(): Promise<string[]> {
    return namesIn(await this.json('GET', '/api/tags', undefined, AbortSignal.timeout(STATUS_TIMEOUT_MS)));
  }

  /** Names of the models that are in memory right now. */
  async loaded(): Promise<string[]> {
    return namesIn(await this.json('GET', '/api/ps', undefined, AbortSignal.timeout(STATUS_TIMEOUT_MS)));
  }

  /** Writes a reply and passes on the text as it comes. Throws the signal's reason when it is aborted. */
  async chat(request: {
    model: string;
    messages: OllamaMessage[];
    options: OllamaOptions;
    signal: AbortSignal;
    onText: (text: string) => void;
  }): Promise<{ tokensPerSecond: number | null }> {
    const { model, messages, options, signal, onText } = request;
    let tokensPerSecond: number | null = null;
    for await (const part of this.lines('/api/chat', { model, messages, options, stream: true }, signal)) {
      const text = (part.message as Json | undefined)?.content;
      if (typeof text === 'string' && text) onText(text);
      if (part.done === true) tokensPerSecond = speed(part);
    }
    return { tokensPerSecond };
  }

  /** One answer in one piece, with the tools the model wants to use. Used by the agent. */
  async chatOnce(request: {
    model: string;
    messages: OllamaMessage[];
    tools: OllamaTool[];
    options: OllamaOptions;
    signal: AbortSignal;
  }): Promise<{ content: string; toolCalls: ModelToolCall[] }> {
    const { signal, tools, ...rest } = request;
    const body = { ...rest, stream: false, ...(tools.length > 0 ? { tools } : {}) };
    const message = ((await this.json('POST', '/api/chat', body, signal)).message ?? {}) as Json;
    const calls = Array.isArray(message.tool_calls) ? (message.tool_calls as Json[]) : [];
    return {
      content: typeof message.content === 'string' ? message.content : '',
      toolCalls: calls
        .map((call) => call.function as Json | undefined)
        .filter((fn): fn is Json => typeof fn?.name === 'string')
        .map((fn) => ({ name: String(fn.name), arguments: fn.arguments })),
    };
  }

  /** Loads a model into memory, so the first answer comes sooner. */
  async load(model: string, signal: AbortSignal): Promise<void> {
    await this.json('POST', '/api/generate', { model, stream: false }, signal);
  }

  /** Frees the memory a model uses. */
  async unload(model: string): Promise<void> {
    await this.json('POST', '/api/generate', { model, keep_alive: 0, stream: false }, AbortSignal.timeout(UNLOAD_TIMEOUT_MS));
  }

  /** Downloads a model. percent is null while Ollama does not report a size. */
  async pull(model: string, onProgress: (percent: number | null) => void, signal: AbortSignal): Promise<void> {
    for await (const part of this.lines('/api/pull', { model, stream: true }, signal)) {
      const { total, completed } = part;
      onProgress(typeof total === 'number' && total > 0 ? Math.min(100, Math.floor((Number(completed ?? 0) / total) * 100)) : null);
    }
  }

  private async json(method: string, path: string, body?: Json, signal?: AbortSignal): Promise<Json> {
    const res = await this.request(method, path, body, signal);
    try {
      return (await res.json()) as Json;
    } catch {
      signal?.throwIfAborted();
      throw new OllamaError('other', 'Ollama sent an answer this app does not understand');
    }
  }

  /** Ollama streams one JSON object per line. */
  private async *lines(path: string, body: Json, signal: AbortSignal): AsyncGenerator<Json> {
    const res = await this.request('POST', path, body, signal);
    const parts = res.body as unknown as AsyncIterable<Uint8Array> | null;
    const decoder = new TextDecoder();
    let rest = '';
    let finished = false;
    try {
      for await (const bytes of parts ?? []) {
        rest += decoder.decode(bytes, { stream: true });
        const lines = rest.split('\n');
        rest = lines.pop() ?? '';
        for (const line of lines) {
          const part = parseLine(line, body.model as string);
          if (!part) continue;
          finished ||= part.done === true || part.status === 'success';
          yield part;
        }
      }
    } catch (err) {
      signal.throwIfAborted();
      if (err instanceof OllamaError) throw err;
      throw new OllamaError('not_running', 'Ollama stopped while it was answering');
    }
    const last = parseLine(rest, body.model as string);
    if (last) yield last;
    if (!finished && last?.done !== true && last?.status !== 'success') {
      throw new OllamaError('other', 'Ollama stopped before the answer was complete');
    }
  }

  private async request(method: string, path: string, body?: Json, signal?: AbortSignal): Promise<Response> {
    let res: Response;
    try {
      res = await fetch(this.url + path, {
        method,
        signal,
        ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
      });
    } catch {
      signal?.throwIfAborted();
      throw new OllamaError('not_running', 'Ollama is not running on the PC. Start Ollama and try again.');
    }
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw explain(errorIn(text) ?? `Ollama answered with status ${res.status}`, String(body?.model ?? ''), res.status);
    }
    return res;
  }
}

function parseLine(line: string, model: string): Json | null {
  if (!line.trim()) return null;
  let part: Json;
  try {
    part = JSON.parse(line) as Json;
  } catch {
    throw new OllamaError('other', 'Ollama sent an answer this app does not understand');
  }
  if (typeof part.error === 'string') throw explain(part.error, model);
  return part;
}

function errorIn(text: string): string | null {
  try {
    const { error } = JSON.parse(text) as Json;
    return typeof error === 'string' ? error : null;
  } catch {
    return null;
  }
}

/** Turns Ollama's own error text into a sentence that says what to do. */
function explain(error: string, model: string, status?: number): OllamaError {
  if (status === 404 || /model .*not found|try pulling it/i.test(error)) {
    return new OllamaError(
      'model_missing',
      `The model ${model} is not installed on the PC. Press "Download model" in the Ownstream Host window, or run: ollama pull ${model}`,
    );
  }
  if (/memory|vram/i.test(error)) {
    return new OllamaError('memory', 'The PC does not have enough free memory for this model. Close other programs or choose a smaller model.');
  }
  return new OllamaError('other', `Ollama reported a problem: ${error.slice(0, 300)}`);
}

function namesIn(body: Json): string[] {
  const models = Array.isArray(body.models) ? (body.models as Json[]) : [];
  return models.map((m) => m.name ?? m.model).filter((name): name is string => typeof name === 'string');
}

function speed(part: Json): number | null {
  const tokens = Number(part.eval_count);
  const seconds = Number(part.eval_duration) / 1e9;
  return tokens > 0 && seconds > 0 ? Math.round((tokens / seconds) * 10) / 10 : null;
}

/** Ollama lists "qwen2.5" as "qwen2.5:latest". */
export function hasModel(installed: readonly string[], model: string): boolean {
  return installed.includes(model) || installed.includes(`${model}:latest`);
}
