import { useCallback, useEffect, useState } from 'react';
import type { Credential, CredentialGrant, CredentialStatus } from '@qlan-ro/mainframe-types';
import { explainRefusal } from '@/features/credentials/approver';
import { NativeProblem, problemCode } from '@/features/credentials/problems';
import { syncRequests, useCredentialRequests } from '@/features/credentials/requests';
import { listAutomations } from '@/lib/api/automations';
import { credentialsApi } from '@/lib/api/credentials';
import { getHost } from '@/lib/host';
import { loadGrantees, type Grantees } from './grantees';

export interface Credentials {
  status: CredentialStatus;
  /** Why this app cannot approve changes here, or null. */
  blocked: unknown;
  list: Credential[];
  keys: Credential[];
  automations: Awaited<ReturnType<typeof listAutomations>> | null;
  grants: ReadonlyMap<string, CredentialGrant[]>;
  names: Grantees;
}

type State =
  | { phase: 'loading' }
  | { phase: 'failed'; error: unknown }
  | { phase: 'other_key' }
  | { phase: 'ready'; data: Credentials };

/** Whether this Mac's key controls the worker. Gives a worker without a key this one. */
async function signerProblem(workerId: string): Promise<unknown> {
  const approval = getHost().credentialApproval;
  if (!approval) return new NativeProblem('mac_only');
  try {
    await approval.check(workerId);
    return null;
  } catch (error) {
    return explainRefusal(workerId, error);
  }
}

/** A worker that doesn't answer fails the whole page; with any other problem it can still be read. */
const NO_ANSWER = new Set(['unreachable', 'not_offered', 'not_paired', 'unknown_worker']);

async function load(port: number, workerId: string): Promise<State> {
  const blocked = await signerProblem(workerId);
  const code = problemCode(blocked) ?? '';
  if (code === 'other_key') return { phase: 'other_key' };
  if (NO_ANSWER.has(code)) return { phase: 'failed', error: blocked };
  const [status, all] = await Promise.all([credentialsApi.status(), credentialsApi.list(), syncRequests()]);
  const list = all.filter((credential) => credential.purpose !== 'automation');
  const keys = all.filter((c) => c.purpose === 'automation');
  const automations = keys.length ? await listAutomations().catch(() => null) : [];
  const grants = await Promise.all(
    list.map(async ({ id }) => [id, await credentialsApi.grants(id)] as [string, CredentialGrant[]]),
  );
  const names = await loadGrantees(
    port,
    grants.flatMap(([, of]) => of),
  );
  return { phase: 'ready', data: { status, blocked, list, keys, automations, grants: new Map(grants), names } };
}

/** What the page shows for one worker. Mount it once per worker. */
export function useCredentials(port: number, workerId: string) {
  const [state, setState] = useState<State>({ phase: 'loading' });
  const [round, setRound] = useState(0);
  const applied = useCredentialRequests(
    ({ items }) => items.filter(({ state }) => state === 'approved' || state === 'answered').length,
  );
  useEffect(() => {
    let current = true;
    load(port, workerId).then(
      (next) => current && setState(next),
      (error: unknown) => current && setState({ phase: 'failed', error }),
    );
    return () => {
      current = false;
    };
  }, [port, workerId, round, applied]);
  const reload = useCallback(() => setRound((n) => n + 1), []);
  const retry = useCallback(() => {
    setState({ phase: 'loading' });
    setRound((n) => n + 1);
  }, []);
  return { state, reload, retry };
}
