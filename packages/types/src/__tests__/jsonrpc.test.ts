import { expect, it } from 'vitest';
import { JsonRpcResponseSchema } from '../acp/jsonrpc.js';

const envelope = { jsonrpc: '2.0', id: 1 };

it.each([{ result: {}, error: { code: 1, message: 'x' } }, { result: 42, error: null }, {}])(
  'rejects invalid response outcomes %j',
  (outcome) => {
    expect(JsonRpcResponseSchema.safeParse({ ...envelope, ...outcome }).success).toBe(false);
  },
);

it('preserves a null result', () => {
  const response = { ...envelope, result: null };
  expect(JsonRpcResponseSchema.parse(response)).toEqual(response);
});
