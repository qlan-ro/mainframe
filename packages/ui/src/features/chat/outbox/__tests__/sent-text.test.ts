import { expect, it } from 'vitest';
import { prependSessionReferences } from '../../session-references/reference-line';
import { expandSessionMentions } from '../../session-references/session-mention';
import { composeMessage } from '../../composer/draft-content/compose-message';
import type { DraftItem } from '../../composer/draft-content/draft-content-store';
import { draftOfSent } from '../sent-text';

it('gives a sent message back with its captures, their notes and its session mentions, other files aside', () => {
  const capture: DraftItem = {
    kind: 'capture',
    id: 'c1',
    type: 'element',
    imageDataUrl: 'data:image/png;base64,YQ==',
    selector: 'a[title="`x`"]',
    note: 'too wide',
  };
  const references = new Map([['Fix login', '/sessions/1.jsonl']]);
  const text = 'see @Fix login\n\nand this';
  const wire = prependSessionReferences(expandSessionMentions(text, ['Fix login']), references);
  const { body } = composeMessage(wire, [capture]);
  const files = [
    { file: new File(['a'], 'element1.png', { type: 'image/png' }), data: 'YQ==' },
    { file: new File(['b'], 'trace.log', { type: 'text/plain' }), data: 'Yg==' },
  ];

  const draft = draftOfSent(body, files);

  expect(draft).toMatchObject({ text, references: { 'Fix login': '/sessions/1.jsonl' } });
  expect(draft.items).toEqual([{ ...capture, id: expect.any(String) }]);
  expect(draft.attachments.map(({ name }) => name)).toEqual(['trace.log']);
});
