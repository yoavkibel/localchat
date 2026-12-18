import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import fs from 'node:fs';
import path from 'node:path';
import type { Repo } from '../lib/repo.js';
import type { Attachment } from '../../shared/types.js';
import { estimateTokens } from '../../shared/tokens.js';
import { FILES_DIR } from '../config.js';
import { extractText, IMAGE_EXTENSIONS, UnsupportedFileError } from '../lib/extract.js';
import { newId } from '../lib/util.js';

export function registerProjectRoutes(app: FastifyInstance, repo: Repo): void {
  app.get('/api/projects', async () => repo.listProjects());

  app.post('/api/projects', async (req) => {
    const { name } = z.object({ name: z.string().min(1).max(120) }).parse(req.body);
    return repo.createProject(name);
  });

  app.get('/api/projects/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const p = repo.getProject(id);
    if (!p) return reply.code(404).send({ error: 'Project not found' });
    return { ...p, files: repo.listFiles(id), chats: repo.listChats().filter((c) => c.projectId === id) };
  });

  app.patch('/api/projects/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const patch = z
      .object({
        name: z.string().min(1).max(120).optional(),
        instructions: z.string().max(50000).optional(),
        defaultModel: z.string().nullable().optional(),
      })
      .parse(req.body);
    const p = repo.updateProject(id, patch);
    if (!p) return reply.code(404).send({ error: 'Project not found' });
    return p;
  });

  app.delete('/api/projects/:id', async (req) => {
    const { id } = req.params as { id: string };
    const { deleteChats } = z.object({ deleteChats: z.enum(['true', 'false']).optional() }).parse(req.query);
    for (const f of repo.listFiles(id)) fs.rmSync(path.join(FILES_DIR, f.id), { recursive: true, force: true });
    repo.deleteProject(id, deleteChats === 'true');
    return { ok: true };
  });

  // Knowledge files: text is extracted locally and stored; the original is kept on disk too.
  app.post('/api/projects/:id/files', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!repo.getProject(id)) return reply.code(404).send({ error: 'Project not found' });
    const added = [];
    const errors: string[] = [];
    for await (const part of req.files()) {
      const data = await part.toBuffer();
      try {
        const text = await extractText(part.filename, data);
        if (!text) throw new UnsupportedFileError(`"${part.filename}" contains no extractable text.`);
        const fileId = newId();
        const dir = path.join(FILES_DIR, fileId);
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, path.basename(part.filename)), data);
        added.push(repo.addFile({ id: fileId, projectId: id, name: part.filename, mime: part.mimetype, size: data.length, text, tokens: estimateTokens(text) }));
      } catch (e) {
        errors.push(e instanceof UnsupportedFileError ? e.message : `Could not read "${part.filename}".`);
        req.log.warn({ err: e }, 'file extraction failed');
      }
    }
    return { files: added, errors };
  });

  app.get('/api/files/:id', async (req, reply) => {
    const f = repo.getFileText((req.params as { id: string }).id);
    if (!f) return reply.code(404).send({ error: 'File not found' });
    return f;
  });

  app.delete('/api/files/:id', async (req) => {
    const { id } = req.params as { id: string };
    repo.deleteFile(id);
    fs.rmSync(path.join(FILES_DIR, id), { recursive: true, force: true });
    return { ok: true };
  });

  // One-off chat attachments: extract text (or base64 an image) and hand it back to the browser.
  app.post('/api/extract', async (req) => {
    const out: Attachment[] = [];
    const errors: string[] = [];
    for await (const part of req.files()) {
      const data = await part.toBuffer();
      const ext = path.extname(part.filename).toLowerCase();
      if (IMAGE_EXTENSIONS.has(ext)) {
        out.push({ name: part.filename, kind: 'image', data: data.toString('base64'), mime: part.mimetype });
        continue;
      }
      try {
        const text = await extractText(part.filename, data);
        out.push({ name: part.filename, kind: 'text', text });
      } catch (e) {
        errors.push(e instanceof UnsupportedFileError ? e.message : `Could not read "${part.filename}".`);
      }
    }
    return { attachments: out, errors };
  });
}
