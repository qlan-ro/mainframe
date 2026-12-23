import { z } from 'zod';
import type { Device, Peer } from './cloud-relay';

/** A device that asked for a stream before anyone on this daemon trusted its key. */
export type UnverifiedPeer = Peer & {
  /** Twelve groups of five digits. Both people must see the same ones. */
  code: string;
  firstSeenAt: string;
};

const refusal = z.object({
  reason: z.enum(['unverified', 'waiting-for-owner']),
  code: z.string().min(1),
  peer: z.object({ userId: z.string(), membershipId: z.string(), publicKey: z.string() }),
});
/**
 * Why the daemon answered 409 to `POST /api/relay/view`.
 * `unverified`: confirm the owner's device here. `waiting-for-owner`: the owner has to confirm this one.
 */
export type RelayRefusal = z.infer<typeof refusal>;

export function relayRefusal(body: unknown): RelayRefusal | null {
  return refusal.safeParse(body).data ?? null;
}

/** Milliseconds before retry number `attempt` (from 0) while the owner has not confirmed this device. */
export function waitingRetryDelay(attempt: number) {
  return Math.min(5000 * 2 ** Math.max(0, attempt), 60_000);
}

/** Calls `/api/relay/{path}` on a daemon and returns `data`. GET without a body, POST with one. */
export type RelayRequest = (path: string, body?: unknown) => Promise<unknown>;

export function createRelayDevice(request: RelayRequest) {
  const call = async <T>(path: string, body?: unknown) => (await request(path, body)) as T;
  const device: Device = {
    identity: () => call('device'),
    invite: (input) => call('invitations', input),
    accept: (input) => call('inviter', input),
    forget: (proof) => call('invitations/forget', { proof }),
  };
  return {
    ...device,
    unverified: () => call<UnverifiedPeer[]>('unverified'),
    trust: ({ userId, membershipId, publicKey }: Peer) => call<void>('trust', { userId, membershipId, publicKey }),
  };
}
export type RelayDevice = ReturnType<typeof createRelayDevice>;
