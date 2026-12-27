import express from 'express';
import request from 'supertest';
import { TRUSTED_PROXIES } from './client-address';

describe('the address of a visitor behind proxies', () => {
  const app = express();
  app.set('trust proxy', TRUSTED_PROXIES);
  app.get('/', (req, res) => void res.json(req.ip));
  // The test itself connects from this computer, like the last proxy in front of the server.
  const seen = async (forwardedFor?: string) => {
    const call = request(app).get('/');
    return (await (forwardedFor ? call.set('X-Forwarded-For', forwardedFor) : call)).body as string;
  };

  it('is the visitor and not a proxy of Render or Cloudflare', async () => {
    expect(await seen('203.0.113.7, 172.68.10.20, 10.197.3.4')).toBe('203.0.113.7');
    expect(await seen('203.0.113.7, 10.197.3.4')).toBe('203.0.113.7');
    expect(await seen('2001:db8::7, 2400:cb00:12::1, 10.24.0.9')).toBe('2001:db8::7');
  });

  it('is the visitor behind the nginx load balancer, which sends one address', async () => {
    expect(await seen('203.0.113.7')).toBe('203.0.113.7');
    expect(await seen('192.168.1.20')).toBe('192.168.1.20');
  });

  it('cannot be invented by the visitor, because only what the proxies added counts', async () => {
    expect(await seen('198.51.100.1, 203.0.113.7, 172.68.10.20, 10.197.3.4')).toBe('203.0.113.7');
  });

  it('is the address of the connection without a proxy', async () => {
    expect(await seen()).toMatch(/127\.0\.0\.1$|^::1$/);
  });
});
