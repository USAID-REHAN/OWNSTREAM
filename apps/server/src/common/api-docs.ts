import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, OpenAPIObject, SwaggerModule } from '@nestjs/swagger';

/** Routes that need no login at all. Everything else needs one of the two tokens below. */
const OPEN = [/^\/api\/health/, /^\/api\/host\/pairing-/, /^\/api\/telegram\/webhook/];
/** Routes of the host app on the PC. */
const HOST = /^\/api\/host\//;

/**
 * The API endpoints as an OpenAPI 3 document, shown at /api/docs (Swagger UI) and given as JSON at
 * /api/docs-json. Each endpoint is grouped by its first path part and marked with the login it needs.
 */
export function buildApiDocument(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle('Ownstream API')
    .setDescription(
      [
        'REST endpoints of the Ownstream server. The realtime part (presence, AI chat relay, stream signalling) runs over Socket.IO in the /realtime namespace and is described in docs/API_ENDPOINTS.md.',
        '',
        '**Logins**',
        '- `supabase`: the website sends the access token of its Supabase login (a JWT signed with ES256). The server checks the signature with the public keys of Supabase.',
        '- `deviceJwt`: the host app sends a JWT for 15 minutes from `POST /api/host/token`, signed by the server with HS256.',
        '- `deviceToken`: the long-lived token from pairing (`Authorization: Device <token>`). Of the REST routes, only `POST /api/host/token` gets it from host apps since 0.3.0 (older ones send it everywhere). The realtime connection signs in with it in `host:hello`.',
      ].join('\n'),
    )
    .setVersion('0.3.0')
    .addBearerAuth({ type: 'http', scheme: 'bearer', bearerFormat: 'JWT', description: 'Supabase access token of the website' }, 'supabase')
    .addBearerAuth({ type: 'http', scheme: 'bearer', bearerFormat: 'JWT', description: 'Access token of the host app, from POST /api/host/token' }, 'deviceJwt')
    .addApiKey({ type: 'apiKey', in: 'header', name: 'Authorization', description: 'Device <token>, the token from pairing' }, 'deviceToken')
    .build();
  const document = SwaggerModule.createDocument(app, config);
  for (const [path, item] of Object.entries(document.paths)) {
    const group = path.split('/')[2] === 'host' ? 'host app' : (path.split('/')[2] ?? 'other');
    for (const operation of Object.values(item)) {
      if (typeof operation !== 'object' || operation === null || !('responses' in operation)) continue;
      operation.tags = [group];
      operation.security = OPEN.some((open) => open.test(path))
        ? []
        : HOST.test(path)
          ? path === '/api/host/token'
            ? [{ deviceToken: [] }]
            : [{ deviceJwt: [] }, { deviceToken: [] }]
          : [{ supabase: [] }];
    }
  }
  return document;
}

export function setUpApiDocs(app: INestApplication): void {
  SwaggerModule.setup('api/docs', app, () => buildApiDocument(app), { jsonDocumentUrl: 'api/docs-json', customSiteTitle: 'Ownstream API' });
}
