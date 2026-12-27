// Stands in for api.telegram.org. The server under test loads fake-telegram-hook.mjs first, which sends its calls here,
// so no test message ever leaves this PC.
import { createServer } from 'node:http';

export async function startFakeTelegram() {
  const sent = [];
  const server = createServer(async (request, response) => {
    let text = '';
    for await (const part of request) text += part;
    const body = JSON.parse(text || '{}');
    const method = request.url.split('/').pop();
    if (method === 'sendMessage') sent.push(body);
    const result = method === 'getMe' ? { username: 'OwnstreamTestBot' } : { message_id: sent.length };
    response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ ok: true, result }));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { url: `http://127.0.0.1:${server.address().port}`, sent, stop: () => new Promise((resolve) => server.close(resolve)) };
}
