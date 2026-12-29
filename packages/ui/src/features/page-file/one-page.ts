import type { CloudArtifactBundle } from '@qlan-ro/mainframe-client-core/api/cloud-artifacts';
import type { WorkspaceReport } from '@qlan-ro/mainframe-types';
import { decodeDraftFile, encodeTextToBase64 } from '@/features/artifact-library/draft-files';
import { localFile } from '@/features/published-artifacts/sandbox-document';

type Part = 'script' | 'style' | 'image';
/** The `data:` address that stands for a file the page asks for, when that file is at hand. */
type PartAt = (part: Part, address: string) => string | undefined;

const PLACES = [
  { part: 'script', selector: 'script[src]', attribute: 'src' },
  { part: 'style', selector: 'link[rel~="stylesheet" i][href]', attribute: 'href' },
  { part: 'image', selector: 'img[src]', attribute: 'src' },
] as const;

const textUrl = (mime: string, text: string) => `data:${mime};charset=utf-8,${encodeURIComponent(text)}`;

function onePage(html: string, partAt: PartAt): string {
  const page = new DOMParser().parseFromString(html, 'text/html');
  for (const { part, selector, attribute } of PLACES)
    for (const element of page.querySelectorAll(selector)) {
      const inside = partAt(part, element.getAttribute(attribute)!);
      if (!inside) continue;
      element.setAttribute(attribute, inside);
      element.removeAttribute('srcset');
      element.removeAttribute('integrity');
    }
  for (const other of page.querySelectorAll('meta[charset], meta[http-equiv="content-type" i]')) other.remove();
  const charset = page.createElement('meta');
  charset.setAttribute('charset', 'utf-8');
  page.head.prepend(charset);
  return `<!doctype html>\n${page.documentElement.outerHTML}\n`;
}

/** An opened report with the files the worker sent along. */
export function reportPage({ html, scripts, styles, images }: WorkspaceReport): string {
  return onePage(html, (part, address) => {
    const files = { script: scripts, style: styles, image: images }[part];
    const file = new Map(Object.entries(files)).get(address);
    if (file === undefined || part === 'image') return file;
    return textUrl(part === 'script' ? 'text/javascript' : 'text/css', file);
  });
}

/** A page of an artifact with the artifact's other files. */
export function artifactPage(bundle: CloudArtifactBundle, path: string, html: string): string {
  function image(from: string, address: string) {
    const file = localFile(bundle, from, address);
    if (!file) return;
    if (/\.svg$/i.test(file.path)) return `data:image/svg+xml;base64,${file.contentBase64}`;
    const { imageMime } = decodeDraftFile(file.path, file.contentBase64);
    return imageMime ? `data:${imageMime};base64,${file.contentBase64}` : undefined;
  }
  return onePage(html, (part, address) => {
    if (part === 'image') return image(path, address);
    const file = localFile(bundle, path, address);
    const text = file && decodeDraftFile(file.path, file.contentBase64).text;
    if (!file || typeof text !== 'string') return;
    if (part === 'script') return textUrl('text/javascript', text);
    const sheet = text.replace(/url\(\s*(["']?)([^"')]+)\1\s*\)/gi, (whole, _quote, inner: string) => {
      const inside = image(file.path, inner.trim());
      return inside ? `url(${inside})` : whole;
    });
    return `data:text/css;charset=utf-8;base64,${encodeTextToBase64(sheet)}`;
  });
}
