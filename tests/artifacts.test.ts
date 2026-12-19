import { describe, it, expect } from 'vitest';
import { extractArtifacts } from '../shared/artifacts';
import { buildSrcDoc } from '../web/src/components/sandbox';

const page = '<!DOCTYPE html>\n<html><head><title>Chess</title></head><body><script>1</script></body></html>';

describe('extractArtifacts', () => {
  it('finds a complete html page and its title', () => {
    const r = extractArtifacts('Here:\n```html\n' + page + '\n```\nDone');
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ kind: 'html', title: 'Chess', complete: true });
  });
  it('marks an unclosed block incomplete', () => {
    expect(extractArtifacts('```html\n' + page)[0].complete).toBe(false);
  });
  it('ignores small snippets and other languages', () => {
    expect(extractArtifacts('```html\n<div>hi</div>\n```')).toHaveLength(0);
    expect(extractArtifacts('```js\n' + page + '\n```')).toHaveLength(0);
  });
  it('finds several, svg too', () => {
    const r = extractArtifacts('```html\n' + page + '\n```\n~~~svg\n<svg viewBox="0 0 1 1"></svg>\n~~~\n```html\n' + page + '\n```');
    expect(r.map((a) => a.kind)).toEqual(['html', 'svg', 'html']);
  });
});

describe('buildSrcDoc', () => {
  it('injects CSP inside <head> and keeps doctype first', () => {
    const d = buildSrcDoc({ kind: 'html', code: page }, false);
    expect(d.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(d.indexOf('Content-Security-Policy')).toBeGreaterThan(d.indexOf('<head>'));
    expect(d.indexOf('Content-Security-Policy')).toBeLessThan(d.indexOf('<title>'));
  });
  it('omits CSP when network is allowed', () => {
    expect(buildSrcDoc({ kind: 'html', code: page }, true)).not.toContain('Content-Security-Policy');
  });
  it('handles fragments without head', () => {
    expect(buildSrcDoc({ kind: 'html', code: '<script>1</script>' }, false)).toContain('Content-Security-Policy');
  });
});
