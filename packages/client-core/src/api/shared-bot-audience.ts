/** Who can use a shared bot, and so read every conversation with it. */
import type { CloudMember } from './cloud';
import type { SharedBot } from './cloud-bots';
import type { CloudWorker } from './cloud-workers';

export type Audience = { members: CloudMember[]; workers: CloudWorker[] };
/** Who a shared bot is for. Without `audience`, everyone with access to its worker. */
export type BotAudience = Pick<SharedBot, 'workerId' | 'audience' | 'membershipIds'>;

export function memberName(members: readonly CloudMember[], membershipId: string): string | undefined {
  return members.find((m) => m.membershipId === membershipId)?.name;
}

export function listNames(names: readonly string[]): string {
  if (names.length < 3) return names.join(' and ');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

export function workerName(audience: Audience, workerId: string) {
  return audience.workers.find((w) => w.id === workerId)?.name ?? 'its project worker';
}

const ownersOf = (members: readonly CloudMember[]) =>
  members.filter((m) => m.role === 'owner').map((m) => m.membershipId);

/** Everyone who can use the bot's worker, the project owner included. Undefined while that isn't known. */
export function workerMembers({ members, workers }: Audience, workerId: string): string[] | undefined {
  const worker = workers.find((w) => w.id === workerId);
  if (worker?.projectWide) return members.map((m) => m.membershipId);
  return worker?.grantedMembershipIds && [...new Set([...ownersOf(members), ...worker.grantedMembershipIds])];
}

/** Everyone who can use the bot, and so read all its conversations. */
export function readersOf(audience: Audience, bot: BotAudience): string[] | undefined {
  if (bot.audience !== 'selected') return workerMembers(audience, bot.workerId);
  return [...new Set([...ownersOf(audience.members), ...(bot.membershipIds ?? [])])];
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
