// Artifact detection and the system-prompt addendum. Shared by server (prompt) and web (rendering).

export interface Artifact {
  kind: 'html' | 'svg';
  title: string;
  code: string;
  /** false while the closing fence has not streamed in yet */
  complete: boolean;
}

/** Appended to the system prompt of every chat so models know how to ship runnable pages. */
export const ARTIFACT_PROMPT = `When the user asks you to build something that can run in a browser (a game, app, tool, calculator, visualization, page, animation), deliver it as ONE complete, self-contained HTML document in a single \`\`\`html code block: inline <style> and <script>, no external files, no CDN links, no network requests (the app is offline and sandboxed). Put a short <title> in the document. Keep any explanation outside the code block and brief. For a standalone image or icon you may use a \`\`\`svg block instead.

Quality rules for these documents:
- Build the whole thing, fully working. Never write placeholders, "simple example", TODO comments, or "add logic here". If it is a game, it must be playable from the first load: all pieces/objects drawn, all rules implemented, input handled, win/lose or end states shown.
- Show messages on the page, never with alert(), confirm() or prompt().
- Draw with what the browser has: Unicode glyphs (for example chess pieces ♔♕♖♗♘♙♚♛♜♝♞♟), emoji, CSS or <canvas>. Make it look polished: centered layout, readable sizes, hover and selected states, a status line.
- Write straightforward JavaScript that you are sure is correct. Prefer a smaller feature set that works over a larger one that is broken.
- When asked to change something you built earlier, reply with the full updated document, not a diff.`;
/** Sent as a hidden follow-up turn so the model proofreads its own page. */
export const REVIEW_PROMPT = `Review the HTML document you just wrote as a strict code reviewer. Look for: placeholders or stubs ("simple example", TODO), missing features the request implies, JavaScript errors, wrong rules or logic, things that are never drawn or never wired to input, and anything that would not work offline. Fix every problem. Reply with ONLY the complete corrected document in one \`\`\`html code block, no commentary. If it is already correct and complete, return it unchanged.`;

const OPEN = /^ {0,3}(`{3,}|~{3,})\s*([\w+-]*)[^\n]*$/;

/** Does an html/svg snippet look like a whole page rather than an illustrative fragment? */
export function isArtifactCode(lang: string, code: string): boolean {
  const l = lang.toLowerCase();
  const t = code.trim();
  if (l === 'svg') return /^<svg[\s>]/i.test(t) || /^<\?xml/i.test(t);
  if (l !== 'html') return false;
  if (/<!doctype\s+html|<html[\s>]/i.test(t)) return true;
  return /<script[\s>]/i.test(t) && t.length > 400;
}

export function artifactTitle(kind: Artifact['kind'], code: string): string {
  const t = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(code)?.[1]?.trim();
  if (t) return t.replace(/\s+/g, ' ').slice(0, 80);
  const h = /<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(code)?.[1]?.replace(/<[^>]+>/g, '').trim();
  if (h) return h.slice(0, 80);
  return kind === 'svg' ? 'SVG image' : 'Untitled page';
}

/** Find artifact-worthy fenced blocks in a markdown message, in order. */
export function extractArtifacts(text: string): Artifact[] {
  const out: Artifact[] = [];
  if (!text || !/```|~~~/.test(text)) return out;
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const open = OPEN.exec(lines[i]);
    if (!open) continue;
    const fence = open[1];
    const lang = open[2];
    const body: string[] = [];
    let closed = false;
    let j = i + 1;
    for (; j < lines.length; j++) {
      const m = /^ {0,3}(`{3,}|~{3,})\s*$/.exec(lines[j]);
      if (m && m[1][0] === fence[0] && m[1].length >= fence.length) {
        closed = true;
        break;
      }
      body.push(lines[j]);
    }
    i = j; // resume after the block
    const code = body.join('\n');
    if (!isArtifactCode(lang, code)) continue;
    const kind = lang.toLowerCase() === 'svg' ? 'svg' : 'html';
    out.push({ kind, title: artifactTitle(kind, code), code, complete: closed });
  }
  return out;
}
