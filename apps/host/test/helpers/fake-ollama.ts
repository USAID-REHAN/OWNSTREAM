import { createServer, IncomingMessage, Server, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface ChatCall {
  model: string;
  messages: { role: string; content: string; tool_calls?: unknown[]; tool_name?: string }[];
  stream: boolean;
  options?: { temperature?: number; num_ctx?: number };
  tools?: { function: { name: string } }[];
}

export type ModelAnswer =
  | { text: string; pieceDelayMs?: number; failAfter?: number }
  | { content?: string; tools: { name: string; arguments: unknown }[] }
  | { error: string; status?: number }
  | { hang: true };

/** A model that asks for one tool. */
export const useTool = (name: string, args: unknown): ModelAnswer => ({ tools: [{ name, arguments: args }] });

/**
 * Stands in for Ollama and speaks its real HTTP format: one JSON object per line while streaming. The
 * bytes are cut in odd places on purpose, also in the middle of a letter, as it happens on a network.
 */
export class FakeOllama {
  installed = ['qwen2.5:3b', 'llama3.2:1b'];
  loaded = new Set<string>();
  readonly chats: ChatCall[] = [];
  readonly generates: { model: string; keep_alive?: number }[] = [];
  /** Chat requests the host gave up on before the answer was complete. */
  aborted = 0;
  /** Decides what the model says. Gets the request and how many came before it. */
  answer: (call: ChatCall, index: number) => ModelAnswer = () => ({ text: 'Hello from the model.' });
  private server!: Server;

  static async start(port = 0): Promise<FakeOllama> {
    const fake = new FakeOllama();
    fake.server = createServer((req, res) => void fake.handle(req, res));
    await new Promise<void>((ready) => fake.server.listen(port, '127.0.0.1', ready));
    return fake;
  }

  get url(): string {
    return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  async stop(): Promise<void> {
    this.server.closeAllConnections();
    await new Promise((done) => this.server.close(done));
  }

  /** Answers each chat request with the next entry; the last one repeats. */
  script(...answers: ModelAnswer[]): void {
    const first = this.chats.length;
    this.answer = (_call, index) => answers[Math.min(index - first, answers.length - 1)];
  }

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const body = await readJson(req);
    const model = String(body.model ?? '');
    switch (`${req.method} ${req.url}`) {
      case 'GET /api/version':
        return send(res, 200, { version: '0.12.0' });
      case 'GET /api/tags':
        return send(res, 200, { models: this.installed.map((name) => ({ name, model: name, size: 1_900_000_000 })) });
      case 'GET /api/ps':
        return send(res, 200, { models: [...this.loaded].map((name) => ({ name, model: name })) });
      case 'POST /api/generate':
        this.generates.push(body as never);
        if (!this.installed.includes(model)) return send(res, 404, { error: `model '${model}' not found` });
        if (body.keep_alive === 0) this.loaded.delete(model);
        else this.loaded.add(model);
        return send(res, 200, { model, response: '', done: true, done_reason: body.keep_alive === 0 ? 'unload' : 'load' });
      case 'POST /api/pull':
        return this.pull(res, model);
      case 'POST /api/chat':
        return this.chat(res, body as unknown as ChatCall);
      default:
        return send(res, 404, { error: 'not found' });
    }
  }

  private async chat(res: ServerResponse, call: ChatCall): Promise<void> {
    this.chats.push(structuredClone(call));
    let complete = false;
    res.on('close', () => {
      if (!complete) this.aborted += 1;
    });
    if (!this.installed.includes(call.model)) {
      complete = true;
      return send(res, 404, { error: `model '${call.model}' not found` });
    }
    const answer = this.answer(call, this.chats.length - 1);
    if ('hang' in answer) return;
    if ('error' in answer) {
      complete = true;
      return send(res, answer.status ?? 500, { error: answer.error });
    }
    this.loaded.add(call.model);
    const end = { model: call.model, created_at: new Date().toISOString(), done: true, done_reason: 'stop', eval_count: 40, eval_duration: 2_000_000_000 };
    const toolCalls = 'tools' in answer ? answer.tools.map((fn) => ({ function: fn })) : undefined;
    const content = 'text' in answer ? answer.text : (answer.content ?? '');

    if (!call.stream) {
      complete = true;
      return send(res, 200, { ...end, message: { role: 'assistant', content, ...(toolCalls ? { tool_calls: toolCalls } : {}) } });
    }
    res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
    const pieces = content.match(/[\s\S]{1,6}/gu) ?? [];
    const delay = 'pieceDelayMs' in answer ? (answer.pieceDelayMs ?? 0) : 0;
    const failAfter = 'failAfter' in answer ? answer.failAfter : undefined;
    for (const [i, piece] of pieces.entries()) {
      if (res.destroyed) return;
      if (failAfter === i) {
        complete = true;
        res.end(`${JSON.stringify({ error: 'llama runner process has terminated' })}\n`);
        return;
      }
      await this.writeInPieces(res, `${JSON.stringify({ model: call.model, message: { role: 'assistant', content: piece }, done: false })}\n`);
      if (delay) await sleep(delay);
    }
    complete = true;
    res.end(`${JSON.stringify({ ...end, message: { role: 'assistant', content: '' } })}\n`);
  }

  private async pull(res: ServerResponse, model: string): Promise<void> {
    res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
    res.write(`${JSON.stringify({ status: 'pulling manifest' })}\n`);
    for (const completed of [0, 50, 100]) {
      res.write(`${JSON.stringify({ status: 'pulling layer', digest: 'sha256:1', total: 100, completed })}\n`);
      await sleep(5);
    }
    this.installed.push(model);
    res.end(`${JSON.stringify({ status: 'success' })}\n`);
  }

  /** Cuts a line into two writes at a place that is often inside a multi-byte letter. */
  private async writeInPieces(res: ServerResponse, line: string): Promise<void> {
    const bytes = Buffer.from(line, 'utf8');
    const multiByte = bytes.findIndex((b) => b >= 0xc0);
    const cut = multiByte >= 0 ? multiByte + 1 : Math.floor(bytes.length / 2);
    res.write(bytes.subarray(0, cut));
    await sleep(1);
    res.write(bytes.subarray(cut));
  }
}

export const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const parts: Buffer[] = [];
  for await (const part of req) parts.push(part as Buffer);
  return parts.length > 0 ? (JSON.parse(Buffer.concat(parts).toString('utf8')) as Record<string, unknown>) : {};
}

function send(res: ServerResponse, status: number, body: object): void {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}
