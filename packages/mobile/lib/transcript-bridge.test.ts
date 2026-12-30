import { expect, it } from 'vitest';
import {
  decodeEmbedEvent,
  embedExternalLink,
  embedNavigationAllowed,
  transcriptDocumentUrl,
} from './transcript-bridge';

const server = 'http://127.0.0.1:39827';
const previousBuild = 'a'.repeat(64);
const currentBuild = 'b'.repeat(64);
const document = transcriptDocumentUrl(server, currentBuild);
const endpoint = 'https://daemon.example';

it('gives each verified archive its own document URL on the same server', () => {
  expect(document).toBe(`${server}/transcript.html?v=${currentBuild}`);
  expect(transcriptDocumentUrl(server + '/', currentBuild)).toBe(document);
  expect(transcriptDocumentUrl(server, previousBuild)).not.toBe(document);
  expect(new URL(document).origin).toBe(new URL(transcriptDocumentUrl(server, previousBuild)).origin);
});

it('allows only the bundled document of this build to navigate', () => {
  expect(embedNavigationAllowed(document, { url: document, isTopFrame: true })).toBe(true);
  for (const url of [
    `${server}/transcript.html`,
    transcriptDocumentUrl(server, previousBuild),
    document + '&next=1',
    document + '#anchor',
    endpoint,
    'about:blank',
  ]) {
    expect(embedNavigationAllowed(document, { url, isTopFrame: true })).toBe(false);
    expect(embedNavigationAllowed(document, { url, isTopFrame: false })).toBe(false);
  }
});

it('lets HTML previews load in frames of the page, and never in its place', () => {
  for (const url of [endpoint + '/api/html-preview-document/hp_0123?ticket=t', 'about:srcdoc']) {
    expect(embedNavigationAllowed(document, { url, isTopFrame: false })).toBe(true);
    expect(embedNavigationAllowed(document, { url, isTopFrame: true })).toBe(false);
    expect(embedNavigationAllowed(document, { url })).toBe(false);
  }
});

it('allows external HTTP links without credentials', () => {
  expect(embedExternalLink('https://example.com/a', document, endpoint)).toBe('https://example.com/a');
  expect(embedExternalLink('mailto:a@example.com', document, endpoint)).toBe('mailto:a@example.com');
  for (const url of [
    endpoint + '/api',
    document,
    'file:///foo',
    'https://user:pass@example.com',
    'javascript:void(0)',
  ]) {
    expect(embedExternalLink(url, document, endpoint)).toBeUndefined();
  }
});

it('ignores malformed and incompatible bridge events', () => {
  expect(decodeEmbedEvent('{')).toBeUndefined();
  expect(decodeEmbedEvent('{"version":2,"type":"ready"}')).toBeUndefined();
  expect(decodeEmbedEvent('{"version":1,"type":"ready"}')).toEqual({ version: 1, type: 'ready' });
});

function decode(event: object) {
  return decodeEmbedEvent(JSON.stringify({ version: 1, ...event }));
}

it('requires a chat ID and text for quote events', () => {
  const quote = { type: 'quote', chatId: 'chat-1', text: 'Quoted text' };
  expect(decode(quote)).toMatchObject(quote);
  expect(decode({ ...quote, chatId: undefined })).toBeUndefined();
  expect(decode({ ...quote, text: 42 })).toBeUndefined();
});

it('takes a message back only with its chat, ID and text', () => {
  const taken = { type: 'take-back', chatId: 'chat-1', messageId: 'm1', content: 'Skip it', attachmentIds: ['a1'] };
  expect(decode(taken)).toMatchObject(taken);
  expect(decode({ ...taken, messageId: undefined })).toBeUndefined();
  expect(decode({ ...taken, content: 42 })).toBeUndefined();
});

it('accepts the queued message conflict code only on failure', () => {
  const result = { type: 'result', requestId: '1', ok: false, code: 'queued_message_gone' };
  expect(decode(result)).toMatchObject(result);
  expect(decode({ ...result, ok: true })).toBeUndefined();
  expect(decode({ ...result, code: 'unknown' })).toBeUndefined();
});

it('validates queue rows and context usage on chat state events', () => {
  const state = {
    type: 'chat-state',
    chatId: 'chat-1',
    canSend: true,
    load: 'ready',
    runState: 'running',
    queuedCount: 1,
    hasMessages: true,
    queueRows: [{ messageId: 'message-1', content: 'Queued text' }],
    contextPercent: 12.5,
  };
  expect(decode({ ...state, gatePending: true })).toMatchObject({ ...state, gatePending: true });
  expect(decode({ ...state, gatePending: 'false' })).toBeUndefined();
  expect(decode({ ...state, hasMessages: undefined })).toMatchObject({ type: 'archive-outdated' });
  expect(decode({ ...state, queueRows: {} })).toBeUndefined();
  expect(decode({ ...state, queueRows: [{ messageId: 'message-1' }] })).toBeUndefined();
  expect(decode({ ...state, contextPercent: '12.5' })).toBeUndefined();
  expect(decode({ ...state, contextPercent: null })).toBeUndefined();
});

it('validates message actions including the optional bookmark command', () => {
  const event = {
    type: 'message-actions',
    chatId: 'chat-1',
    text: 'Reply',
    markdown: '**Reply**',
    bookmark: { id: '1', label: 'Bookmark turn' },
  };
  expect(decode(event)).toMatchObject(event);
  expect(decode({ ...event, action: 'copy' })).toMatchObject({ action: 'copy' });
  expect(decode({ ...event, action: 'unknown' })).toBeUndefined();
  expect(decode({ ...event, bookmark: undefined })).toMatchObject({ text: event.text });
  expect(decode({ ...event, chatId: undefined })).toBeUndefined();
  expect(decode({ ...event, markdown: 42 })).toBeUndefined();
  expect(decode({ ...event, bookmark: { id: '1', label: 'Unknown action' } })).toBeUndefined();
});

it('accepts link actions only with a chat ID and named items', () => {
  const event = {
    version: 1,
    type: 'link-actions',
    chatId: 'chat',
    id: '1',
    title: '/repo/a.ts',
    items: [{ label: 'Open file' }, { label: 'Copy absolute path', copy: '/repo/a.ts' }],
  };
  const decode = (change: object) => decodeEmbedEvent(JSON.stringify({ ...event, ...change }));
  expect(decode({})).toEqual(event);
  for (const change of [{ chatId: undefined }, { items: [] }, { items: [{ label: '' }] }, { title: undefined }]) {
    expect(decode(change)).toBeUndefined();
  }
});

it('accepts navigation only with valid source and destination chat IDs', () => {
  const event = { type: 'open-session', chatId: 'parent', targetChatId: 'child', kind: 'task' };
  expect(decode(event)).toMatchObject(event);
  expect(decode({ ...event, kind: 'fork' })).toMatchObject({ kind: 'fork' });
  expect(decode({ ...event, kind: 'place' })).toMatchObject({ kind: 'place' });
  expect(decode({ ...event, kind: undefined })).toBeUndefined();
  expect(decode({ ...event, targetChatId: 'https://example.com' })).toBeUndefined();
  expect(decode({ ...event, chatId: undefined })).toBeUndefined();
});

it('accepts a session command list, or null once the session left, only with a chat ID and named commands', () => {
  const event = { version: 1, type: 'commands', chatId: 'chat-1' };
  const command = { name: 'review', description: 'Review', hint: 'arguments (optional)', origin: { source: 'skill' } };
  for (const commands of [[command], [], null]) {
    expect(decodeEmbedEvent(JSON.stringify({ ...event, commands }))).toEqual({ ...event, commands });
  }
  for (const invalid of [
    event,
    { ...event, chatId: undefined, commands: [] },
    { ...event, commands: [{ ...command, name: '' }] },
    { ...event, commands: [{ ...command, description: undefined }] },
    { ...event, commands: 'review' },
  ]) {
    expect(decodeEmbedEvent(JSON.stringify(invalid))).toBeUndefined();
  }
});

it('validates the find state the transcript reports for the native find bar', () => {
  const state = {
    type: 'find-state',
    chatId: 'chat-1',
    available: true,
    open: true,
    query: 'lantern',
    current: 2,
    total: 5,
    loading: false,
    truncated: false,
  };
  expect(decode(state)).toMatchObject(state);
  expect(decode({ ...state, error: 'Search failed' })).toMatchObject({ error: 'Search failed' });
  expect(decode({ ...state, total: -1 })).toBeUndefined();
  expect(decode({ ...state, chatId: 'bad id' })).toBeUndefined();
  expect(decode({ ...state, available: undefined })).toBeUndefined();
});
