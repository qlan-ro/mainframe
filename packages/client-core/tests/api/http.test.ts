/** The request helpers behind every daemon REST wrapper: endpoint tests cover only their own URL, method and body. */
import { expect, it, vi } from 'vitest';
import { ApiRequestError, createHttpClient, expectField } from '../../src/api/http';

const URL = 'http://127.0.0.1:31415/api/things';

/** A local client whose one request is answered with `status` and the JSON `body`; no body means it is not JSON. */
function answering(status: number, body?: unknown) {
  const json = vi.fn(async () => {
    if (body === undefined) throw new SyntaxError('not json');
    return body;
  });
  const fetch = vi.fn(async (_url: string, _init: object) => ({ ok: status < 400, status, json }));
  const client = createHttpClient({ getBaseUrl: () => 'http://127.0.0.1:31415', getToken: () => null }, fetch as never);
  return { ...client, fetch, json };
}

it('request unwraps the envelope, and sends JSON headers only with a body', async () => {
  const { request, fetch } = answering(200, { success: true, data: { id: 'x-1', values: [1, 2] } });
  await expect(request('GET', URL)).resolves.toEqual({ id: 'x-1', values: [1, 2] });
  await request('POST', URL, { name: 'new thing', count: 2 });
  expect(fetch.mock.calls).toStrictEqual([
    [URL, { method: 'GET' }],
    [URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"name":"new thing","count":2}' }],
  ]);
});

it('the other helpers resolve their own answer: empty envelope, no content, raw plugin body', async () => {
  await expect(answering(200, { success: true }).requestEmpty('POST', URL, {})).resolves.toBeUndefined();
  await expect(answering(200, { todos: [{ id: 't' }] }).requestPlugin('GET', URL)).resolves.toEqual({
    todos: [{ id: 't' }],
  });

  const { requestNoContent, requestPluginNoContent, fetch, json } = answering(204);
  await expect(requestNoContent('DELETE', URL)).resolves.toBeUndefined();
  await expect(requestPluginNoContent('DELETE', URL)).resolves.toBeUndefined();
  expect(json).not.toHaveBeenCalled();
  expect(fetch).toHaveBeenLastCalledWith(URL, { method: 'DELETE', headers: {} });
});

const HELPERS = ['request', 'requestEmpty', 'requestNoContent', 'requestPlugin', 'requestPluginNoContent'] as const;

it.each(HELPERS)('%s throws the daemon’s error on an HTTP failure', async (helper) => {
  await expect(answering(404, { error: 'missing' })[helper]('DELETE', URL)).rejects.toThrow('missing');
});

it.each(['request', 'requestEmpty'] as const)('%s throws the error of an unsuccessful envelope', async (helper) => {
  const client = answering(200, { success: false, error: 'operation rejected' });
  await expect(client[helper]('POST', URL, {})).rejects.toThrow('operation rejected');
});

it.each([
  [422, { message: 'validation failed' }, 'validation failed'],
  [401, undefined, 'The daemon rejected this request as unauthorized (HTTP 401).'],
  [403, undefined, 'The daemon rejected this request as unauthorized (HTTP 403).'],
  [413, undefined, 'The daemon rejected this request as too large (HTTP 413).'],
  [418, undefined, 'The daemon rejected this request (HTTP 418).'],
  [500, undefined, 'The daemon failed to handle this request (HTTP 500).'],
  [503, undefined, 'The daemon failed to handle this request (HTTP 503).'],
])('a %i answered with %j reads "%s"', async (status, body, message) => {
  await expect(answering(status, body).request('GET', URL)).rejects.toMatchObject({ message, details: [] });
});

it('carries the readable `errors[]` beside the message, dropping malformed entries', async () => {
  const errors = [
    { stepId: 'v1', message: 'Name it.' },
    { message: 'No step.' },
    'text',
    null,
    { stepId: 's' },
    { message: 7 },
  ];
  const failure = await answering(400, { error: 'nope', errors })
    .request('POST', URL, {})
    .catch((reason: unknown) => reason);
  expect(failure).toBeInstanceOf(ApiRequestError);
  expect(failure).toMatchObject({
    message: 'nope',
    details: [
      { stepId: 'v1', message: 'Name it.' },
      { stepId: null, message: 'No step.' },
    ],
  });
});

it('carries the confirmToken of a 409, and only a string one', async () => {
  for (const [token, expected] of [
    ['abc', 'abc'],
    [null, undefined],
    [7, undefined],
  ] as const) {
    const failure = await answering(409, { error: 'would lose work', confirmToken: token })
      .requestEmpty('POST', URL, {})
      .catch((reason: unknown) => reason);
    expect(failure).toMatchObject({ status: 409, message: 'would lose work', confirmToken: expected });
  }
});

it('expectField returns a present field, even an empty one, and names a missing one', () => {
  expect(expectField({ todos: [] }, 'todos')).toEqual([]);
  for (const body of [{ todo: { id: '1' } }, { todos: undefined }, null]) {
    expect(() => expectField(body, 'todos')).toThrow('Plugin response missing field "todos"');
  }
});
