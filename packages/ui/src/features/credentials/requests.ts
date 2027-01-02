/**
 * The credential requests of the active worker. The worker lists only waiting ones, so this remembers what
 * became of those it saw. Approving happens in a window of the Mac app that this page can only ask for.
 */
import { create } from 'zustand';
import type { CredentialChange, CredentialRequest, CredentialRequestEnded } from '@qlan-ro/mainframe-types';
import { getChat } from '@/lib/api/chats';
import { credentialsApi } from '@/lib/api/credentials';
import { useActiveWorkerId, workerLabel } from '@/features/projects/placement/worker-client';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { getHost } from '@/lib/host';
import { workerInSentence } from '@/lib/daemon/local-target';
import { approvesItself, explainRefusal } from './approver';
import { NativeProblem, problemCode } from './problems';

/** `answered`: approved or declined somewhere this app doesn't see. */
export type RequestState = 'waiting' | 'approved' | 'declined' | 'expired' | 'failed' | 'answered';

export interface TrackedRequest {
  request: CredentialRequest;
  state: RequestState;
  /** The person already knows of it: asked for here, opened, or put off. */
  known: boolean;
  endedAt: number | null;
}

interface Requests {
  workerId: string | null;
  items: TrackedRequest[];
  /** A second Mac that approves its own requests. */
  approvedThere: boolean;
}

/** Long enough to read what happened; the worker forgets an ended request after the same time. */
const KEEP_ENDED_MS = 10 * 60_000;

export const useCredentialRequests = create<Requests>(() => ({
  workerId: null,
  items: [],
  approvedThere: false,
}));

/** What waits for an approval on the worker on screen. Empty in an app that cannot approve. */
export function useWaitingRequests(): CredentialRequest[] {
  const active = useActiveWorkerId();
  const { workerId, items } = useCredentialRequests();
  if (workerId !== active || !getHost().credentialApproval) return [];
  return items.filter((item) => item.state === 'waiting').map((item) => item.request);
}

/** The computer that approves the requests of the worker on screen, or null when this one does. */
export function useApprovedOn(): string | null {
  const active = useActiveWorkerId();
  const there = useCredentialRequests(({ workerId, approvedThere }) => workerId === active && approvedThere);
  return there ? workerInSentence(workerLabel(active)) : null;
}

/** Runs `change` only while `workerId` is still the worker on screen. */
function update(workerId: string, change: (items: TrackedRequest[]) => TrackedRequest[]) {
  if (getActiveDaemon().id !== workerId) return;
  useCredentialRequests.setState((state) => ({
    workerId,
    items: change(state.workerId === workerId ? state.items : []),
    approvedThere: state.workerId === workerId && state.approvedThere,
  }));
}

function noteApprover(workerId: string, approvedThere: boolean) {
  update(workerId, (items) => items);
  if (getActiveDaemon().id === workerId) useCredentialRequests.setState({ approvedThere });
}

const patch = (id: string, fields: Partial<TrackedRequest>) => (items: TrackedRequest[]) =>
  items.map((item) => (item.request.id === id ? { ...item, ...fields } : item));

/** An end that is already known stays: the worker cannot tell approved from declined. */
const end = (id: string, state: RequestState) => (items: TrackedRequest[]) =>
  items.map((item) =>
    item.request.id === id && item.state === 'waiting' ? { ...item, state, endedAt: Date.now() } : item,
  );

/** A request that left the list: over, or added while the list was on its way. */
async function settle(workerId: string, id: string) {
  try {
    await credentialsApi.request(id);
  } catch (error) {
    const code = problemCode(error);
    if (code === 'request_expired') update(workerId, end(id, 'expired'));
    else if (code === 'request_used') update(workerId, end(id, 'answered'));
    else if (code === 'request_not_found') update(workerId, end(id, 'failed'));
  }
}

/** Rejects when the worker didn't answer; what was known then stays. */
export async function syncRequests(): Promise<void> {
  const workerId = getActiveDaemon().id;
  const waiting = await credentialsApi.requests();
  const known = useCredentialRequests.getState();
  const seenIds = new Set(known.workerId === workerId ? known.items.map(({ request }) => request.id) : []);
  if (getActiveDaemon().id !== workerId) return;
  await Promise.all(
    waiting.map(async (request) => {
      const chatId = request.grant?.chatId;
      if (!chatId || seenIds.has(request.id)) return;
      const chat = await getChat(0, chatId).catch(() => null);
      if (request.grant) request.grant.sessionName = chat?.title || 'Untitled session';
    }),
  );
  // A worker that doesn't say keeps Review, which then tells why it failed.
  if (waiting.some(({ id }) => !seenIds.has(id)))
    noteApprover(workerId, await approvesItself(workerId).catch(() => false));
  const ids = new Set(waiting.map((request) => request.id));
  let left: string[] = [];
  update(workerId, (items) => {
    const kept = items.filter((item) => item.endedAt === null || Date.now() - item.endedAt < KEEP_ENDED_MS);
    const seen = new Set(kept.map((item) => item.request.id));
    left = kept.filter((item) => item.state === 'waiting' && !ids.has(item.request.id)).map((item) => item.request.id);
    const fresh = waiting.filter((request) => !seen.has(request.id));
    if (!fresh.length && kept.length === items.length) return items;
    return [...kept, ...fresh.map((request) => ({ request, state: 'waiting' as const, known: false, endedAt: null }))];
  });
  await Promise.all(left.map((id) => settle(workerId, id)));
}

/** Asks for a change. It waits until someone decides it in the approval window (`openRequest`). */
export async function askFor(change: CredentialChange): Promise<CredentialRequest> {
  const workerId = getActiveDaemon().id;
  const request = await credentialsApi.ask(change);
  track(workerId, request);
  return request;
}

/** Lists a request made outside this store, so nobody is told about their own. */
export function track(workerId: string, request: CredentialRequest) {
  const asked = { request, state: 'waiting' as const, known: true, endedAt: null };
  update(workerId, (items) => [...items.filter((item) => item.request.id !== request.id), asked]);
}

/** A refusal may mean that the request is over; then the list should say so at once. */
async function refused(workerId: string, id: string, error: unknown): Promise<never> {
  if (problemCode(error)?.startsWith('request_')) await settle(workerId, id);
  throw error;
}

export async function openRequest(id: string): Promise<void> {
  const workerId = getActiveDaemon().id;
  const approval = getHost().credentialApproval;
  if (!approval) throw new NativeProblem('mac_only');
  update(workerId, patch(id, { known: true }));
  try {
    await approval.open(workerId, id);
  } catch (error) {
    const problem = await explainRefusal(workerId, error).catch(() => error);
    if (problemCode(problem) === 'approved_on_that_mac') noteApprover(workerId, true);
    return refused(workerId, id, problem);
  }
}

export async function declineRequest(id: string): Promise<void> {
  const workerId = getActiveDaemon().id;
  try {
    await credentialsApi.decline(id);
    update(workerId, end(id, 'declined'));
  } catch (error) {
    return refused(workerId, id, error);
  }
}

/** Whether the worker stored the change, once its request is over. `answered` alone doesn't say. */
export async function wasApplied({ request, state }: TrackedRequest): Promise<boolean> {
  if (state !== 'answered') return state === 'approved';
  const now = (await credentialsApi.list()).find(({ id }) => id === request.credential?.id);
  return !!now && Date.parse(now.updatedAt) >= request.createdAt;
}

/** Resolves once somebody decided the request or it expired. */
export function whenOver(id: string): Promise<TrackedRequest | null> {
  return new Promise((resolve) => {
    const check = ({ items }: Requests) => {
      const item = items.find(({ request }) => request.id === id);
      if (item?.state === 'waiting') return;
      stop();
      resolve(item ?? null);
    };
    const stop = useCredentialRequests.subscribe(check);
    check(useCredentialRequests.getState());
  });
}

export const putOff = (id: string) => update(getActiveDaemon().id, patch(id, { known: true }));

/** What the approval window reports. A closed window decides nothing. */
export function requestEnded({ workerId, requestId, outcome }: CredentialRequestEnded) {
  if (outcome !== 'closed') update(workerId, end(requestId, outcome));
}
