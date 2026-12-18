import { describe, it, expect } from 'vitest';
import { trimToContext, type PromptMessage } from '../server/lib/context';

const m = (role: PromptMessage['role'], n: number, tag = ''): PromptMessage => ({ role, content: tag + 'a'.repeat(n) });

describe('trimToContext', () => {
  it('keeps everything when it fits', () => {
    const msgs = [m('system', 100), m('user', 100), m('assistant', 100), m('user', 100)];
    const r = trimToContext(msgs, 8192);
    expect(r.trimmedTurns).toBe(0);
    expect(r.messages).toHaveLength(4);
  });

  it('drops oldest turns first and never the system prompt', () => {
    const msgs = [
      m('system', 400, 'SYS'),
      m('user', 3600, 'u1'), m('assistant', 3600, 'a1'),
      m('user', 3600, 'u2'), m('assistant', 3600, 'a2'),
      m('user', 400, 'u3'),
    ];
    const r = trimToContext(msgs, 2500, 500);
    expect(r.messages[0].content.startsWith('SYS')).toBe(true);
    expect(r.trimmedTurns).toBeGreaterThan(0);
    expect(r.messages.some((x) => x.content.startsWith('u1'))).toBe(false);
    expect(r.messages[r.messages.length - 1].content.startsWith('u3')).toBe(true);
  });

  it('never leaves an assistant message as the first conversational message', () => {
    const msgs = [m('user', 3600), m('assistant', 3600), m('user', 100)];
    const r = trimToContext(msgs, 2000, 200);
    const convo = r.messages.filter((x) => x.role !== 'system');
    expect(convo[0].role).toBe('user');
  });

  it('keeps the newest user message and flags overflow when it alone is too big', () => {
    const r = trimToContext([m('system', 100), m('user', 100000)], 2048, 512);
    expect(r.messages).toHaveLength(2);
    expect(r.overflow).toBe(true);
  });
});
