import { decodeDraftFile } from '@/features/artifact-library/draft-files';
import type { CloudArtifactBundle } from '@qlan-ro/mainframe-client-core/api/cloud-artifacts';

const BLOCKED = 'base,meta,script,iframe,frame,frameset,object,embed,portal,fencedframe,template,noscript,svg,math';
const LOCAL_ORIGIN = 'https://bundle.invalid';
const PASSIVE_ATTRIBUTES =
  /^(class|id|style|title|alt|width|height|colspan|rowspan|dir|lang|role|type|value|placeholder|checked|selected|disabled|aria-[a-z-]+)$/i;
const POLICY =
  "default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'";

export function localFile(bundle: CloudArtifactBundle, path: string, url: string | null) {
  if (!url?.trim()) return;
  try {
    const target = new URL(url, LOCAL_ORIGIN + '/' + path.split('/').map(encodeURIComponent).join('/'));
    if (target.origin !== LOCAL_ORIGIN) return;
    const relative = decodeURIComponent(target.pathname.slice(1));
    return bundle.files.find((file) => file.path === relative);
  } catch {
    return;
  }
}

function inlineResource(node: Element, bundle: CloudArtifactBundle, path: string) {
  if (node.localName === 'link') {
    const file =
      node.getAttribute('rel')?.toLowerCase() === 'stylesheet'
        ? localFile(bundle, path, node.getAttribute('href'))
        : undefined;
    if (file?.path && /\.css$/i.test(file.path)) {
      const style = document.createElement('style');
      style.textContent = (decodeDraftFile(file.path, file.contentBase64).text ?? '').replace(/</g, '\\3C ');
      node.replaceWith(style);
    } else {
      node.remove();
    }
  }
  if (node.localName !== 'img') return;
  const file = localFile(bundle, path, node.getAttribute('src'));
  const mime = file && decodeDraftFile(file.path, file.contentBase64).imageMime;
  if (file && mime && /^[A-Za-z0-9+/=\s]+$/.test(file.contentBase64)) {
    return `data:${mime};base64,${file.contentBase64}`;
  }
}

export function sandboxDocument(bundle: CloudArtifactBundle, path: string, html: string) {
  // Template content stays inert while removing document navigation and resolving local assets.
  const template = document.createElement('template');
  template.innerHTML = html;
  for (const node of template.content.querySelectorAll(BLOCKED)) node.remove();
  for (const node of template.content.querySelectorAll('*')) {
    if (node.namespaceURI !== 'http://www.w3.org/1999/xhtml') {
      node.remove();
      continue;
    }
    const image = inlineResource(node, bundle, path);
    for (const { name } of [...node.attributes]) if (!PASSIVE_ATTRIBUTES.test(name)) node.removeAttribute(name);
    if (image) node.setAttribute('src', image);
  }
  return `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${POLICY}">${template.innerHTML}`;
}
