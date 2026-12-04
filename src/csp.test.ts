// 1.0.0: the app's page has a Content-Security-Policy (index.html): scripts only from the app itself.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const csp = /<meta http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)?.[1] ?? '';
const dir = (name: string) => csp.split(';').map((d) => d.trim()).find((d) => d.startsWith(`${name} `)) ?? '';

describe("the app page's Content-Security-Policy", () => {
  it('is there, before any script', () => {
    expect(csp).not.toBe('');
    expect(html.indexOf('Content-Security-Policy')).toBeLessThan(html.indexOf('<script'));
  });
  it('runs scripts from the app only: no other site, no plugins, no base or form sent elsewhere', () => {
    const script = dir('script-src').split(/\s+/).slice(1);
    expect(script.filter((s) => /^(https?:|\*|data:)/.test(s))).toEqual([]);
    expect(dir('object-src')).toBe("object-src 'none'");
    expect(dir('base-uri')).toBe("base-uri 'self'");
    expect(dir('form-action')).toBe("form-action 'self'");
    expect(dir('default-src')).toBe("default-src 'self'");
  });
  it('lets in what the app needs: wasm, its workers, shop photos, and a server or Home Assistant on any address', () => {
    expect(dir('script-src')).toContain("'wasm-unsafe-eval'");
    expect(dir('worker-src')).toContain('blob:');
    expect(dir('img-src')).toContain('https:');
    expect(dir('connect-src')).toContain('http:');
  });
});
