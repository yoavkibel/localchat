import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import multipart from '@fastify/multipart';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ZodError } from 'zod';
import { HOST, PORT, DATA_DIR } from './config.js';
import { openDb } from './db.js';
import { Repo } from './lib/repo.js';
import { registerChatRoutes } from './routes/chats.js';
import { registerChatSend } from './routes/chat-send.js';
import { registerProjectRoutes } from './routes/projects.js';
import { registerModelRoutes } from './routes/models.js';
import { registerDataRoutes } from './routes/data.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const webDist = path.resolve(here, '..', 'web', 'dist');

export async function buildApp(dbPath?: string) {
  const db = openDb(dbPath);
  const repo = new Repo(db);
  const app = Fastify({ logger: { level: process.env.LOG_LEVEL || 'warn' }, bodyLimit: 64 * 1024 * 1024 });
  await app.register(multipart, { limits: { fileSize: 100 * 1024 * 1024, files: 20 } });

  // No stack traces ever reach the UI.
  app.setErrorHandler((err: unknown, req, reply) => {
    if (err instanceof ZodError) {
      return reply.code(400).send({ error: 'Invalid request: ' + err.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; ') });
    }
    req.log.error({ err }, 'request failed');
    const status = (err as { statusCode?: number }).statusCode ?? 500;
    reply.code(status).send({ error: status < 500 ? (err as Error).message : 'Something went wrong on the server.' });
  });

  registerModelRoutes(app, db);
  registerChatRoutes(app, repo);
  registerChatSend(app, repo);
  registerProjectRoutes(app, repo);
  registerDataRoutes(app, db);

  if (fs.existsSync(webDist)) {
    await app.register(fastifyStatic, { root: webDist });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/')) return reply.code(404).send({ error: 'Not found' });
      return reply.sendFile('index.html');
    });
  }
  return app;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const app = await buildApp();
  await app.listen({ host: HOST, port: PORT });
  console.log(`LocalChat running at http://${HOST}:${PORT}  (data: ${DATA_DIR})`);
}
