import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ApiError, ServerApi } from '../src/core/server-api';
import { FakeServer } from './helpers/fake-server';

describe('the login of the PC at the server (JWT)', () => {
  let server: FakeServer;
  let api: ServerApi;
  beforeEach(async () => {
    server = await FakeServer.start();
    api = new ServerApi(server.url, { timeoutMs: 5_000 });
  });
  afterEach(() => server.stop());

  it('sends the pairing token only to get a JWT, and the JWT to every other route', async () => {
    await api.games(server.token);
    await api.device(server.token);
    await api.searchGames(server.token, 'mafia');
    // One JWT is enough for all three requests.
    expect(server.requests.filter((r) => r === 'POST /api/host/token')).toHaveLength(1);
    expect(server.accessTokens.size).toBe(1);
  });

  it('gets a new JWT once when the server refuses the old one', async () => {
    await api.games(server.token);
    server.accessTokens.clear(); // the server forgot it, e.g. it was revoked or the secret changed
    await expect(api.games(server.token)).resolves.toEqual([]);
    expect(server.requests.filter((r) => r === 'POST /api/host/token')).toHaveLength(2);
  });

  it('stops when the PC was removed on the website', async () => {
    await api.games(server.token);
    server.paired = false;
    server.accessTokens.clear();
    await expect(api.games(server.token)).rejects.toMatchObject({ status: 401 } satisfies Partial<ApiError>);
  });

  it('still works with a server from before the JWT, by sending the pairing token', async () => {
    server.tokenRoute = false;
    await expect(api.games(server.token)).resolves.toEqual([]);
    await api.device(server.token);
    // It asked for a JWT once, learnt that the route is missing, and did not ask again.
    expect(server.requests.filter((r) => r === 'POST /api/host/token')).toHaveLength(1);
  });
});
