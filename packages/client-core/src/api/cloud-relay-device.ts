import { z } from 'zod';
import type { Device, Peer } from './cloud-relay';

/** A device whose stream waits for a person to compare the code. Entries expire after seven days. */
export type UnverifiedPeer = Peer & {
  /** What this person is to the daemon that lists them: the viewer of its session, or the owner of one it follows. */
  role: 'viewer' | 'owner';
  projectId: string;
  /** The shared session. Null for a hand-off. */
  sourceId: string | null;
  /** The Cloud offer of a hand-off. */
  handoffId?: string | null;
  /** True when this daemon already trusts the key and only the other person still has to compare the code. */
  trusted: boolean;
  /** Twelve groups of five digits. Both people must see the same ones. */
  code: string;
  firstSeenAt: string;
};

/** A device that opens streams with this daemon without being confirmed again. */
export type TrustedPeer = Peer & { trustedAt: string };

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
    /** Works on this computer's daemon and, signed in as its owner, on a paired remote worker. */
    unverified: () => call<UnverifiedPeer[]>('unverified'),
    /** Confirms a listed device. For one already trusted it only clears the entry. */
    trust: ({ userId, membershipId, publicKey }: Peer) => call<void>('trust', { userId, membershipId, publicKey }),
    /** The devices this daemon trusts. Also answers a paired device of its owner. */
    trusted: () => call<TrustedPeer[]>('trusted'),
    /** On this computer only. Ends every stream to the device, which has to be confirmed again. */
    distrust: ({ userId, membershipId, publicKey }: Peer) =>
      call<{ removed: boolean }>('distrust', { userId, membershipId, publicKey }),
  };
}
export type RelayDevice = ReturnType<typeof createRelayDevice>;
