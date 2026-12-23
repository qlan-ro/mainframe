import type { CloudArtifactBundle } from '@qlan-ro/mainframe-client-core/api/cloud-artifacts';
import type { WorkspaceReport } from '@qlan-ro/mainframe-types';
import { localFile } from '../published-artifacts/sandbox-document';
import { decodeDraftFile } from './draft-files';

const INTERACTIVE = 'script,svg,canvas,button,select,input,textarea,details';

/** Whether the page has parts its still preview leaves out. */
export function isInteractive(html: string) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  if (doc.querySelector(INTERACTIVE)) return true;
  return [...doc.querySelectorAll('*')].some((node) => [...node.attributes].some(({ name }) => /^on/i.test(name)));
}

/** The page and its bundled assets, in the shape the app's HTML report host runs. */
export function interactiveReport(bundle: CloudArtifactBundle, path: string, html: string): WorkspaceReport {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  function assets(selector: string, attribute: string, read: (file: CloudArtifactBundle['files'][number]) => string) {
    const found: Record<string, string> = {};
    for (const node of doc.querySelectorAll(selector)) {
      const url = node.getAttribute(attribute);
      const file = localFile(bundle, path, url);
      const content = file && read(file);
      if (url && content) found[url] = content;
    }
    return found;
  }
  const text = (file: CloudArtifactBundle['files'][number]) =>
    decodeDraftFile(file.path, file.contentBase64).text ?? '';
  return {
    html,
    scripts: assets('script[src]', 'src', text),
    styles: assets('link[rel~="stylesheet" i][href]', 'href', text),
    images: assets('img[src]', 'src', (file) => {
      const { imageMime } = decodeDraftFile(file.path, file.contentBase64);
      return imageMime ? `data:${imageMime};base64,${file.contentBase64}` : '';
    }),
  };
}
