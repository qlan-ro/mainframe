import { expect, it } from 'vitest';
import { createHttpClient } from '../../src/api/http';
import { createMoveTransferApi, createSessionMovesApi } from '../../src/api/session-moves';
import type { ClientFetch } from '../../src/api/http-port';

const check = { advert: { objectFormat: 'sha1', tips: [] }, fingerprint: 'f', updatedAt: 'now' };

function client(answer: () => Response) {
  const requests: Parameters<ClientFetch>[] = [];
  const endpoint = { getBaseUrl: () => 'https://mine.test', getToken: () => 'key' };
  const http = createHttpClient(endpoint, async (...args) => {
    requests.push(args);
    return answer();
  });
  return { moves: createSessionMovesApi(http, 1), files: createMoveTransferApi(http, 1), requests };
}

it('passes the exported bytes to the destination unchanged', async () => {
  const bytes = new Uint8Array([0, 255, 10, 13]);
  const source = client(() => new Response(bytes));
  const bundle = await source.files.exportBundle('chat 1', check);
  expect(new Uint8Array(bundle)).toEqual(bytes);
  expect(source.requests[0]?.[0]).toBe('https://mine.test/api/chats/chat%201/move/export-stream');

  const stored = { moveId: 'move', fingerprint: 'f', bytes: 4 };
  const destination = client(() => Response.json({ success: true, data: stored }));
  expect(await destination.files.uploadBundle('p', 'move', bundle)).toEqual(stored);
  expect(destination.requests).toEqual([
    [
      'https://mine.test/api/projects/p/continuations/move/bundle',
      {
        method: 'PUT',
        headers: { Authorization: 'Bearer key', 'Content-Type': 'application/x-mainframe-move' },
        body: bundle,
      },
    ],
  ]);
});

it('shows the worker’s reason when a move is too large', async () => {
  const error = 'The changes to move are over the 50 MB limit. Push the branch first, then move the session.';
  const { files } = client(() => Response.json({ success: false, error }, { status: 409 }));
  await expect(files.exportBundle('c', check)).rejects.toThrow(error);
  await expect(files.uploadBundle('p', 'm', new ArrayBuffer(1))).rejects.toThrow(error);
});

it('starts, follows and cancels a clone by its id', async () => {
  const clone = { id: 'c/1', url: 'https://example.com/a.git', folder: '/srv/a', status: 'cancelled' };
  const { moves, requests } = client(() => Response.json({ success: true, data: clone }));
  await moves.startClone({ cloneId: 'c/1', url: clone.url, folder: clone.folder });
  await moves.cloneStatus('c/1');
  expect(await moves.cancelClone('c/1')).toEqual(clone);
  expect(requests.map(([url, init]) => `${init.method} ${url}`)).toEqual([
    'POST https://mine.test/api/projects/clones',
    'GET https://mine.test/api/projects/clones/c%2F1',
    'POST https://mine.test/api/projects/clones/c%2F1/cancel',
  ]);
});
