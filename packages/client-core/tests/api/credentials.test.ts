import { expect, it } from 'vitest';
import { createCredentialsApi } from '../../src/api/credentials';
import { ApiRequestError, createHttpClient } from '../../src/api/http';

function clientAnswering(answer: () => Response) {
  const sent: string[] = [];
  const http = createHttpClient(
    { getBaseUrl: () => 'https://worker.test', getToken: () => null },
    async (url, init) => {
      sent.push(`${init?.method} ${url} ${init?.body ?? ''}`.trim());
      return answer();
    },
  );
  return { api: createCredentialsApi(http), sent };
}

it('sends a value only where one was given', async () => {
  const { api, sent } = clientAnswering(() => Response.json({ success: true, data: {} }));
  await api.ask({ action: 'replace_value', credentialId: 'c1' });
  await api.ask({ action: 'replace_value', credentialId: 'c1' }, 'typed');
  await api.ask({ action: 'rename', credentialId: 'c1', name: 'New' });
  await api.approve('r/1', { keyId: 'k', signature: 's' });
  await api.removeGrant('c1', 'g#1');

  const change = '"change":{"action":"replace_value","credentialId":"c1"}';
  expect(sent).toEqual([
    `POST https://worker.test/api/credentials/requests {${change}}`,
    `POST https://worker.test/api/credentials/requests {${change},"value":"typed"}`,
    'POST https://worker.test/api/credentials/requests {"change":{"action":"rename","credentialId":"c1","name":"New"}}',
    'POST https://worker.test/api/credentials/requests/r%2F1/approve {"keyId":"k","signature":"s"}',
    'DELETE https://worker.test/api/credentials/c1/grants/g%231',
  ]);
});

it('keeps the code a refusal is told apart by', async () => {
  const { api } = clientAnswering(() =>
    Response.json({ success: false, code: 'signing_key_missing', error: 'Register the Mac app.' }, { status: 409 }),
  );
  const refused = await api.ask({ action: 'replace_key', publicKey: 'k' }).catch((error: unknown) => error);
  expect(refused).toBeInstanceOf(ApiRequestError);
  expect((refused as ApiRequestError).code).toBe('signing_key_missing');
});
