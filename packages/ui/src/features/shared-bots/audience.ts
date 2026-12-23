import { useEffect, useState } from 'react';
import type { CloudMember, CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { SharedBot } from '@qlan-ro/mainframe-client-core/api/cloud-bots';
import { createCloudWorkersApi, type CloudWorker } from '@qlan-ro/mainframe-client-core/api/cloud-workers';
import type { Account } from '../cloud/account';
import { listNames, memberName } from '../shared-sessions/types';

export type Scope = { account: Account; project: CloudProject };
export type Audience = { members: CloudMember[]; workers: CloudWorker[] };
/** Who a shared bot is for. Without `audience`, everyone with access to its worker. */
export type BotAudience = Pick<SharedBot, 'workerId' | 'audience' | 'membershipIds'>;

const NONE: Audience = { members: [], workers: [] };

export function useAudience({ account, project }: Scope, revision?: number) {
  const [audience, setAudience] = useState<Audience>(NONE);
  useEffect(() => {
    let live = true;
    const workers = createCloudWorkersApi(account.transport, project.id);
    void Promise.all([account.api.members(project.id).catch(() => []), workers.list().catch(() => [])]).then(
      ([members, list]) => {
        if (live && !account.signal.aborted) setAudience({ members, workers: list });
      },
    );
    return () => {
      live = false;
      setAudience(NONE);
    };
  }, [account, project.id, project.membershipId, revision]);
  return audience;
}

export function personName(audience: Audience, membershipId: string, mine: string) {
  if (membershipId === mine) return 'You';
  return audience.members.find((m) => m.membershipId === membershipId)?.name ?? 'Project member';
}

export function workerName(audience: Audience, workerId: string) {
  return audience.workers.find((w) => w.id === workerId)?.name ?? 'its project worker';
}

/** Everyone who can use the bot's worker, the project owner included. Undefined while that isn't known. */
export function workerMembers({ members, workers }: Audience, workerId: string): string[] | undefined {
  const worker = workers.find((w) => w.id === workerId);
  const owner = members.filter((m) => m.role === 'owner').map((m) => m.membershipId);
  if (worker?.projectWide) return members.map((m) => m.membershipId);
  return worker?.grantedMembershipIds && [...new Set([...owner, ...worker.grantedMembershipIds])];
}

/** Everyone who can use the bot, and so read all its conversations. */
export function readersOf(audience: Audience, bot: BotAudience): string[] | undefined {
  if (bot.audience !== 'selected') return workerMembers(audience, bot.workerId);
  const owner = audience.members.filter((m) => m.role === 'owner').map((m) => m.membershipId);
  return [...new Set([...owner, ...(bot.membershipIds ?? [])])];
}

export function nameList(audience: Audience, ids: readonly string[]) {
  return listNames(ids.map((id) => memberName(audience.members, id) ?? 'Project member'));
}

export function audienceText(audience: Audience, bot: BotAudience) {
  const readers = readersOf(audience, bot);
  if (bot.audience === 'selected') return nameList(audience, readers ?? []) || 'The people the owner chose';
  const base = `Everyone with access to ${workerName(audience, bot.workerId)}`;
  return readers?.length ? `${base}: ${nameList(audience, readers)}` : base;
}

/** Who else can read the reader's chats with the bot, by name while they are few. */
export function otherReaders(audience: Audience, bot: SharedBot, mine: string) {
  const others = audience.members.length ? (readersOf(audience, bot) ?? []).filter((id) => id !== mine) : [];
  if (others.length > 0 && others.length < 4) return nameList(audience, others);
  if (bot.audience === 'selected') return `Only the people the owner chose for ${bot.name}`;
  return `Everyone with access to ${bot.workerName}`;
}
