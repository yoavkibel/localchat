import { describe, it, expect, vi, afterEach } from 'vitest';
import { openDb } from '../server/db';
import { checkForUpdates, getCachedCheck, parseTags, parseLibrary } from '../server/lib/updates';
import { setSetting } from '../server/lib/settings';

afterEach(() => vi.unstubAllGlobals());

describe('update check when offline', () => {
  it('never throws and returns the last cached result flagged offline', async () => {
    const db = openDb(':memory:');
    const cached = { checkedAt: 1234, online: true, suggestions: [{ kind: 'new', tag: 'x:1b', family: 'x', reason: 'r', sizeGB: 1, fit: 'great', capabilities: [] }] };
    setSetting(db, 'updates.last', cached);
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fetch failed')));
    const r = await checkForUpdates(db, []);
    expect(r.online).toBe(false);
    expect(r.checkedAt).toBe(1234);
    expect(r.suggestions).toHaveLength(1);
    expect(r.error).toMatch(/offline/i);
    // cache is untouched
    expect(getCachedCheck(db).online).toBe(true);
  });

  it('returns an empty offline result when nothing was ever cached', async () => {
    const db = openDb(':memory:');
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fetch failed')));
    const r = await checkForUpdates(db, []);
    expect(r).toMatchObject({ online: false, checkedAt: null, suggestions: [] });
  });
});

describe('ollama.com parsing', () => {
  it('extracts tag, digest and size from a tags page row', () => {
    const html = `<div class="group px-4 py-3"><a href="/library/demo:7b" class="x"></a><span class="font-mono text-[11px]">abcdef012345</span> 4.7GB</div>`;
    expect(parseTags('demo', html)).toEqual([{ tag: '7b', digest: 'abcdef012345', sizeGB: 4.7 }]);
  });
  it('parses library entries', () => {
    const html = `<li  class="flex items-baseline border-b"><a href="/library/demo"><span  class="inline-flex items-center rounded-md">tools</span><span  class="inline-flex items-center rounded-md">8b</span>Updated&nbsp;</span>\n<span >2 days ago</span></a></li>`;
    const [e] = parseLibrary(html);
    expect(e).toMatchObject({ name: 'demo', capabilities: ['tools'], sizes: ['8b'], updated: '2 days ago' });
  });
});
