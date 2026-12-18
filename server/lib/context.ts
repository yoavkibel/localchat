import { estimateTokens } from '../../shared/tokens.js';

export interface PromptMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
  images?: string[];
}

export interface TrimResult {
  messages: PromptMessage[];
  trimmedTurns: number;
  promptTokens: number;
  /** true when even the newest turn + system prompt exceeds the budget */
  overflow: boolean;
}

function msgTokens(m: PromptMessage): number {
  // +4 for role/template overhead, images ~ 600 tokens each (rough)
  return estimateTokens(m.content) + 4 + (m.images?.length ?? 0) * 600;
}

/**
 * Fit a conversation into `numCtx` tokens, reserving `reserveForReply` for the answer.
 * The system message (index 0 if role=system) is never dropped. Oldest turns are removed
 * first, in user+assistant pairs, so the thread never starts with a dangling assistant reply.
 * The newest user message is always kept.
 */
export function trimToContext(all: PromptMessage[], numCtx: number, reserveForReply = 1024): TrimResult {
  const budget = Math.max(256, numCtx - reserveForReply);
  const system = all.filter((m) => m.role === 'system');
  const convo = all.filter((m) => m.role !== 'system');
  const sysTokens = system.reduce((n, m) => n + msgTokens(m), 0);

  let start = 0;
  let total = sysTokens + convo.reduce((n, m) => n + msgTokens(m), 0);
  while (total > budget && convo.length - start > 1) {
    // drop the oldest message, then any assistant message that would now lead the thread
    total -= msgTokens(convo[start]);
    start++;
    while (start < convo.length - 1 && convo[start].role === 'assistant') {
      total -= msgTokens(convo[start]);
      start++;
    }
  }
  const kept = convo.slice(start);
  return {
    messages: [...system, ...kept],
    trimmedTurns: start,
    promptTokens: total,
    overflow: total > budget,
  };
}
