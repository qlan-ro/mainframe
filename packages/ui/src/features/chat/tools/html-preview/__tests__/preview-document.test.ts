// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { PREVIEW_CSP, PREVIEW_SANDBOX, previewDocument, probeCsp, probeDocument } from '../preview-document';

const directives = (csp: string) => new Map(csp.split('; ').map((d) => [d.split(' ')[0], d.split(' ').slice(1)]));

/** The policy as the parser will read it from the document. */
function policyOf(doc: string): string {
  const parsed = new DOMParser().parseFromString(doc, 'text/html');
  const metas = parsed.head.querySelectorAll('meta[http-equiv="Content-Security-Policy"]');
  return metas[0]?.getAttribute('content') ?? '';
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

  it('sandboxes to an opaque origin with scripts only', () => {
    expect(PREVIEW_SANDBOX.split(' ')).toEqual(['allow-scripts']);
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

describe('probeDocument', () => {
  it('runs the host probe script under the preview policy plus that one script', () => {
    const url = 'tauri://localhost/html-preview-probe.js';
    const doc = probeDocument({ scriptUrl: url, nonce: 'n1', target: 'http://127.0.0.1:31415/health' });
    expect(policyOf(doc)).toBe(probeCsp(url));
    expect(directives(probeCsp(url)).get('script-src')).toEqual(["'unsafe-inline'", url]);
    const script = new DOMParser().parseFromString(doc, 'text/html').querySelector(`script[src="${url}"]`);
    expect(script?.getAttribute('data-nonce')).toBe('n1');
    expect(script?.getAttribute('data-target')).toBe('http://127.0.0.1:31415/health');
  });
});
