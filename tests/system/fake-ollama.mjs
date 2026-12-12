// Stands in for Ollama: the same HTTP format, but the answers come from the test.
import { createServer } from 'node:http';

export async function startFakeOllama() {
  const fake = {
    /** Every chat request the host sent to the model. */
    chats: [],
    loaded: new Set(),
    /** Gets the request, returns { text } or { tool: [name, arguments] }. */
    answer: () => ({ text: 'Hello.' }),
  };

  const server = createServer(async (req, res) => {
    let text = '';
    for await (const chunk of req) text += chunk;
    const body = text ? JSON.parse(text) : {};
    const send = (value) => res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(value));

    if (req.url === '/api/version') return send({ version: '0.12.0' });
    if (req.url === '/api/tags') return send({ models: [{ name: 'qwen2.5:3b', model: 'qwen2.5:3b', size: 1_900_000_000 }] });
    if (req.url === '/api/ps') return send({ models: [...fake.loaded].map((name) => ({ name, model: name })) });
    if (req.url === '/api/generate') {
      if (body.keep_alive === 0) fake.loaded.delete(body.model);
      else fake.loaded.add(body.model);
      return send({ model: body.model, response: '', done: true });
    }
    if (req.url !== '/api/chat') return res.writeHead(404).end('{}');

    fake.chats.push(body);
    const { text: reply = '', tool } = fake.answer(body);
    const message = { role: 'assistant', content: reply, ...(tool ? { tool_calls: [{ function: { name: tool[0], arguments: tool[1] } }] } : {}) };
    const end = { model: body.model, done: true, done_reason: 'stop', eval_count: 40, eval_duration: 1_300_000_000 };
    if (!body.stream) return send({ ...end, message });
    res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
    for (const piece of reply.match(/[\s\S]{1,9}/gu) ?? []) {
      res.write(`${JSON.stringify({ model: body.model, message: { role: 'assistant', content: piece }, done: false })}\n`);
      await new Promise((resolve) => setTimeout(resolve, 8));
    }
    res.end(`${JSON.stringify({ ...end, message: { ...message, content: '' } })}\n`);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  fake.url = `http://127.0.0.1:${server.address().port}`;
  fake.stop = () => {
    server.closeAllConnections();
    return new Promise((resolve) => server.close(resolve));
  };
  return fake;
}
