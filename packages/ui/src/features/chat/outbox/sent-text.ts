/** A sent message's text and files as the draft they can be edited in: the inverse of `composeMessage` and the reference lines. */
import {
  CAPTURE_ROW_RE,
  splitSandboxCaptureBlock,
  stripReferenceLines,
} from '@qlan-ro/mainframe-client-core/transcript/markers/message-markers';
import { parseReferenceLine } from '../session-references/reference-line';
import type { DraftCapture } from '../composer/draft-content/draft-content-store';
import type { RestorableDraft } from './restore-draft';

export interface LoadedFile {
  file: File;
  /** Base64, for the ones that return as a capture. */
  data: string;
}

export const imageOf = ({ file, data }: LoadedFile): string => `data:${file.type};base64,${data}`;

const SESSION_TOKEN = /(^|\s)@session\[([^\]\n]*)\]/g;

export function draftOfSent(content: string, files: readonly LoadedFile[]): RestorableDraft {
  const block = splitSandboxCaptureBlock(content);
  const body = block?.rest ?? content;
  const references: Record<string, string> = {};
  for (const line of body.split('\n')) {
    const reference = parseReferenceLine(line);
    if (reference) references[reference.label] = reference.path;
  }
  const text = stripReferenceLines(body).replace(SESSION_TOKEN, (token, before: string, label: string) =>
    references[label] === undefined ? token : `${before}@${label}`,
  );
  const captures = new Set<LoadedFile>();
  const items = (block?.rowLines ?? []).flatMap((line): DraftCapture[] => {
    const [, label = '', selector, note = ''] = CAPTURE_ROW_RE.exec(line) ?? [];
    const image = files.find(({ file }) => file.name === `${label}.png`);
    if (!image) return [];
    captures.add(image);
    return [
      {
        kind: 'capture',
        id: crypto.randomUUID(),
        type: label.startsWith('element') ? 'element' : 'screenshot',
        imageDataUrl: imageOf(image),
        ...(selector && { selector: selector.replace(/\\u0060/g, '`') }),
        note,
      },
    ];
  });
  return { text, references, items, attachments: files.filter((file) => !captures.has(file)).map(({ file }) => file) };
}
