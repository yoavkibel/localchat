import path from 'node:path';

export const TEXT_EXTENSIONS = new Set([
  '.txt', '.md', '.markdown', '.csv', '.tsv', '.json', '.yaml', '.yml', '.toml', '.xml', '.html', '.css', '.scss',
  '.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs', '.py', '.rb', '.go', '.rs', '.java', '.kt', '.swift', '.c', '.h',
  '.cpp', '.hpp', '.cs', '.php', '.sh', '.zsh', '.bash', '.sql', '.lua', '.r', '.scala', '.ini', '.env', '.log', '.rst', '.tex',
]);
export const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp']);

export class UnsupportedFileError extends Error {}

/** Extract plain text from a file buffer. Everything runs locally. */
export async function extractText(name: string, data: Buffer): Promise<string> {
  const ext = path.extname(name).toLowerCase();
  if (ext === '.pdf') {
    const { PDFParse } = await import('pdf-parse');
    const parser = new PDFParse({ data: new Uint8Array(data) });
    try {
      const r = await parser.getText();
      return r.text.replace(/^-- \d+ of \d+ --$/gm, '').trim();
    } finally {
      await parser.destroy();
    }
  }
  if (ext === '.docx') {
    const mammoth = await import('mammoth');
    const r = await mammoth.extractRawText({ buffer: data });
    return r.value.trim();
  }
  if (TEXT_EXTENSIONS.has(ext) || ext === '') {
    const text = data.toString('utf8');
    if (text.includes('\u0000')) throw new UnsupportedFileError(`"${name}" looks like a binary file.`);
    return text.trim();
  }
  throw new UnsupportedFileError(`Unsupported file type "${ext}". Use txt, md, pdf, docx, csv or source code files.`);
}
