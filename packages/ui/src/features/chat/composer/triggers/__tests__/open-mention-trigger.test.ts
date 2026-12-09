// @vitest-environment jsdom
/**
 * open-mention-trigger — the draft rule and the DOM write behind the composer's
 * add-mention button (todo #316). The four draft cases mirror the click-path
 * table in ComposerAttachmentStrip.test.tsx so the two can't drift.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { mentionDraft, writeComposerDraft } from '../open-mention-trigger';

describe('mentionDraft', () => {
  it.each([
    ['empty draft gets a bare @', '', '@'],
    ['draft with no trailing whitespace gets a leading space', 'hello', 'hello @'],
    ['draft already ending in a space gets none added', 'hello ', 'hello @'],
    ['draft ending in a newline gets none added', 'hello\n', 'hello\n@'],
  ])('%s', (_label, text, expected) => {
    expect(mentionDraft(text)).toBe(expected);
  });
});

describe('writeComposerDraft', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  function mount(initial: string) {
    const host = document.createElement('div');
    const el = document.createElement('textarea');
    el.value = initial;
    host.appendChild(el);
    document.body.appendChild(host);
    return { host, el };
  }

  it('sets the caret before dispatching, so the handler reads the new position', () => {
    const { el } = mount('');
    const caretAtDispatch: Array<number | null> = [];
    el.addEventListener('input', () => caretAtDispatch.push(el.selectionStart));

    writeComposerDraft(el, '@');

    expect(caretAtDispatch).toEqual([1]);
  });
});
