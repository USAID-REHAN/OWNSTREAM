import { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { SupabaseJwtVerifier } from '../src/auth/supabase-jwt.service';
import { TRUSTED_PROXIES } from '../src/common/client-address';
import { SupabaseService } from '../src/supabase/supabase.service';

/** app: only the service key can write it. own: every user can change it. */
export interface Metadata {
  app?: object;
  own?: object;
}

export interface TestUser {
  id: string;
  token: string;
}

export const TEST_PASSWORD = 'the-password-of-every-test-user';

/**
 * Supabase stand-in: each test user gets a made-up access token. Everything else (guards,
 * validation, throttling, services, Postgres) is the real server.
 */
class FakeSupabase {
  readonly users = new Map<string, { id: string; email: string; app_metadata: object; user_metadata: object; created_at: string }>();

  readonly admin = {
    auth: {
      getUser: async (token: string) => {
        const user = this.users.get(token);
        return user ? { data: { user }, error: null } : { data: { user: null }, error: { message: 'invalid token' } };
      },
      admin: {
        getUserById: async (id: string) => ({ data: { user: [...this.users.values()].find((u) => u.id === id) ?? null }, error: null }),
        listUsers: async () => ({ data: { users: [...this.users.values()], total: this.users.size }, error: null }),
      },
    },
    // Profiles live in Supabase; the tests that reach them get "no profile".
    from: () => {
      const builder = {
        select: () => builder,
        update: () => builder,
        eq: () => builder,
        neq: () => builder,
        in: async () => ({ data: [], error: null }),
        maybeSingle: async () => ({ data: null, error: null }),
        then: (resolve: (v: { error: null }) => void) => resolve({ error: null }),
      };
      return builder;
    },
  };

  /** Every test user has the same password. */
  isPassword = async (email: string, password: string) => [...this.users.values()].some((user) => user.email === email) && password === TEST_PASSWORD;

  addUser({ app = {}, own = {} }: Metadata = {}): TestUser {
    const user = { id: randomUUID(), token: `token-${randomUUID()}` };
    this.users.set(user.token, { id: user.id, email: `${user.id}@example.test`, app_metadata: app, user_metadata: own, created_at: new Date().toISOString() });
    return user;
  }
}

export interface TestApp {
  app: INestApplication;
  http: ReturnType<typeof request>;
  db: DataSource;
  addUser(metadata?: Metadata): TestUser;
  /** Changes app_metadata later, as scripts/make-admin.mjs does. */
  setAppMetadata(user: TestUser, app: object): void;
}

/** Starts the whole server the way main.ts does, against the local ownstream_e2e database. */
export async function startTestApp(): Promise<TestApp> {
  const supabase = new FakeSupabase();
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(SupabaseService)
    .useValue(supabase)
    // The made-up tokens are not JWTs, so the server cannot check them itself and asks the fake Supabase,
    // the way it does for a token of the old shared-secret kind. jwt.spec.ts tests the check of real JWTs.
    .overrideProvider(SupabaseJwtVerifier)
    .useValue({ check: async () => ({ result: 'unknown' }), stats: () => ({}) })
    .compile();

  const app = moduleRef.createNestApplication<NestExpressApplication>({ logger: ['error'] });
  app.set('trust proxy', TRUSTED_PROXIES);
  app.setGlobalPrefix('api');
  await app.init();

  return {
    app,
    http: request(app.getHttpServer()),
    db: app.get(DataSource),
    addUser: (metadata) => supabase.addUser(metadata),
    setAppMetadata: (user, app) => {
      supabase.users.get(user.token)!.app_metadata = app;
    },
  };
}

export const bearer = (user: TestUser) => ({ Authorization: `Bearer ${user.token}` });
