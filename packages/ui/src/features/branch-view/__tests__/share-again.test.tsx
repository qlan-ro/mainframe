import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { CloudTransport } from '@qlan-ro/mainframe-client-core/api/cloud';
import { createCloudSharesApi } from '@qlan-ro/mainframe-client-core/api/cloud-shares';
import type { Account } from '../../cloud/account';
import { ShareDialog } from '../../shared-sessions';
import { JAMES, makeFrame, makeShare, MEMBERS } from '../../shared-sessions/__tests__/fixtures';
import { publisher } from '../publish';

const access = vi.hoisted(() => ({ account: null as unknown }));
vi.mock('../../cloud/workspace', () => ({
  projectAccess: () => ({ account: access.account, project: { id: 'cloud-p', membershipId: 'mem-james' } }),
}));

type Row = { requestId: string; sourceId: string; revoked: boolean };
let rows: Row[];
let worker: { refuse: number; sources: string[] };

const ok = (data: unknown) => ({ status: 200, body: { data } });
const refused = (status: number, code: string, error: string) => ({ status, body: { code, error } });

/** Cloud's own rule: a request ID names one share for good, even after that share ended. */
const transport: CloudTransport = async ({ method, path, body }) => {
  if (path.endsWith('/members')) return ok(MEMBERS);
  if (path.endsWith('/source')) return ok({ ticket: 't'.repeat(43) });
  if (method === 'DELETE') {
    rows[Number(path.split('/').at(-1))]!.revoked = true;
    return ok(null);
  }
  const { requestId, sourceId } = body as Row;
  const known = rows.findIndex((row) => row.requestId === requestId);
  if (rows[known]?.revoked) return refused(409, 'share_revoked', 'This share has ended.');
  if (known < 0) rows.push({ requestId, sourceId, revoked: false });
  const id = String(known < 0 ? rows.length - 1 : known);
  return ok(makeShare({ id, sourceId, projectId: 'cloud-p', audience: 'project', membershipIds: undefined }));
};

beforeEach(() => {
  rows = [];
  worker = { refuse: 1, sources: [] };
  access.account = { profile: { id: 'acc-james' }, transport, signal: new AbortController().signal };
  vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
    if (init?.method !== 'POST') return Response.json({ success: true, data: makeFrame() });
    if (worker.refuse-- > 0)
      return Response.json({ success: false, error: 'Couldn’t verify this share.' }, { status: 503 });
    worker.sources.push((JSON.parse(String(init.body)) as Row).sourceId);
    return Response.json({ success: true, data: null });
  });
});
afterEach(() => vi.unstubAllGlobals());

it('shares again after a failed attempt was revoked, under a new request', async () => {
  const user = userEvent.setup();
  const onClose = vi.fn();
  const account = access.account as Account;
  render(
    <ShareDialog
      api={createCloudSharesApi(transport, 'cloud-p')}
      membershipId={JAMES.membershipId}
      port={publisher(account, 'local-p', JAMES.membershipId, 0)}
      chatId="chat"
      onClose={onClose}
    />,
  );
  await user.click(await screen.findByTestId('share-audience-project'));
  await user.click(screen.getByTestId('share-review-ack'));
  await user.click(screen.getByTestId('share-submit'));
  expect(await screen.findByTestId('share-submit-error')).toHaveTextContent('Couldn’t verify this share.');

  await user.click(screen.getByTestId('share-submit'));

  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(rows.map((row) => row.revoked)).toEqual([true, false]);
  expect(worker.sources).toEqual([rows[1]!.sourceId]);
});
