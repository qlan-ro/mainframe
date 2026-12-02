// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PREVIEW_CSP, previewDocument } from '../preview-document';

const directives = (csp: string) => new Map(csp.split('; ').map((d) => [d.split(' ')[0], d.split(' ').slice(1)]));

/** The policy as the parser will read it from the document. */
function policyOf(doc: string): string {
  const parsed = new DOMParser().parseFromString(doc, 'text/html');
  const metas = parsed.head.querySelectorAll('meta[http-equiv="Content-Security-Policy"]');
  return metas[0]?.getAttribute('content') ?? '';
}

/** A string constant from the renderer's Rust policy, with its line continuations joined. */
function rustConstant(name: string): string {
  const source = readFileSync(
    resolve(__dirname, '../../../../../../../app-tauri/src-tauri/src/html_preview/policy.rs'),
    'utf8',
  );
  const match = new RegExp(`pub const ${name}: &str = "((?:[^"\\\\]|\\\\.)*)";`, 's').exec(source);
  if (!match?.[1]) throw new Error(`no ${name} in policy.rs`);
  return match[1].replace(/\\\n\s*/g, '');
}

describe('previewDocument', () => {
  it('denies every request, nested load, form and base change', () => {
    const csp = directives(PREVIEW_CSP);
    for (const directive of ['default-src', 'connect-src', 'frame-src', 'child-src', 'worker-src', 'object-src']) {
      expect(csp.get(directive), directive).toEqual(["'none'"]);
    }
    expect(csp.get('form-action')).toEqual(["'none'"]);
    expect(csp.get('base-uri')).toEqual(["'none'"]);
    expect(csp.get('script-src')).toEqual(["'unsafe-inline'"]);
    expect(csp.get('img-src')).toEqual(['data:', 'blob:']);
  });

  it('matches the header the renderer sends, which adds the sandbox', () => {
    expect(rustConstant('DOCUMENT_CSP')).toBe(`${PREVIEW_CSP}; sandbox allow-scripts`);
  });

  it('puts the host policy first, so the page can add rules but never precede them', () => {
    const page =
      '<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="default-src *">' +
      '<title>x</title></head><body><p>hi</p></body></html>';
    const doc = previewDocument(page);
    expect(policyOf(doc)).toBe(PREVIEW_CSP);
    const parsed = new DOMParser().parseFromString(doc, 'text/html');
    expect(parsed.head.firstElementChild?.getAttribute('charset')).toBe('utf-8');
    expect(parsed.body.textContent).toBe('hi');
  });

  it('keeps markup that tries to close the head early behind the policy', () => {
    const doc = previewDocument('</head><meta http-equiv="Content-Security-Policy" content="default-src *">');
    expect(policyOf(doc)).toBe(PREVIEW_CSP);
  });
});
