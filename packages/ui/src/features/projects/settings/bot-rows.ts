import { workerInSentence } from '@/lib/daemon/local-target';
import type { AdapterInfo, BotDirectory, ProjectBot } from '@qlan-ro/mainframe-types';
import type { SharedBot } from '@qlan-ro/mainframe-client-core/api/cloud-bots';
import type { CloudWorker } from '@qlan-ro/mainframe-client-core/api/cloud-workers';
import type { Origin, RemoteBot } from '../placement/placement-store';

/** One bot on the Bots tab: what it is, what answers for it, its worker and its audience. */
export interface BotRow {
  key: string;
  id: string;
  kind: 'coordinator' | 'private' | 'shared';
  name: string;
  /** The first line of its instructions. Cloud keeps a shared bot's to its owner, so those have none. */
  about: string;
  /** Its provider and, once one was chosen, its model. */
  runsWith: string;
  worker: string;
  state: 'ready' | 'loading' | 'offline' | 'missing' | 'retired';
  /** Why the bot can't be edited or removed now. */
  blocked?: string;
  /** Why the coordinator can't be replaced from here. */
  fixed?: string;
  audience: string;
  /** Listed in every project on its worker. */
  everywhere: boolean;
  /** The bot as its worker last returned it. */
  bot?: ProjectBot;
  place?: Origin;
  remote?: RemoteBot;
  shared?: SharedBot;
}

export interface WorkerRead {
  data?: BotDirectory;
  /** Why the worker couldn't be read. */
  failed?: string;
  /** The bots listed there when this was read. */
  bots?: string;
  stale?: boolean;
}

function readState(read: WorkerRead | undefined, found: boolean): BotRow['state'] {
  if (read?.failed) return 'offline';
  if (found) return 'ready';
  return !read?.data || read.stale ? 'loading' : 'missing';
}

export interface BotSources {
  origin: Origin;
  directory: BotDirectory;
  coordinatorWorker: string;
  /** The coordinator's conversation started, so it stays on `coordinatorWorker`. */
  coordinatorPinned: boolean;
  remote: RemoteBot[];
  reads: Record<string, WorkerRead>;
  shared: SharedBot[];
  cloudWorkers: CloudWorker[];
  adapters: AdapterInfo[];
  /** The model a bot's conversation uses, once it has one here. */
  chatModel: (chatId: string | null) => { adapterId: string; model?: string } | undefined;
  workerName: (id: string) => string;
}

export const placeKey = ({ workerId, projectId }: Origin) => JSON.stringify([workerId, projectId]);

/** A provider and model by name, or only the provider while the model is up to it. */
export function describeModel(adapters: AdapterInfo[], adapterId?: string | null, model?: string | null) {
  if (!adapterId) return 'Default provider';
  const adapter = adapters.find((a) => a.id === adapterId);
  const chosen = model && (adapter?.models.find((m) => m.id === model)?.label ?? model);
  return [adapter?.name ?? adapterId, chosen].filter(Boolean).join(' · ');
}

function fixedElsewhere({ origin, coordinatorPinned, coordinatorWorker, workerName }: BotSources, bot: ProjectBot) {
  if (!coordinatorPinned || coordinatorWorker === origin.workerId) return undefined;
  const worker = workerName(coordinatorWorker);
  return `Your chat with ${bot.name} is on ${workerInSentence(worker)}. Switch to ${workerInSentence(worker)} to replace it.`;
}

export const firstLine = (text: string) => text.trim().split('\n', 1)[0] || 'No instructions yet';

function ownRow(sources: BotSources, bot: ProjectBot): BotRow {
  const { origin, adapters, chatModel, workerName, coordinatorWorker } = sources;
  const used = chatModel(bot.chatId) ?? bot;
  return {
    key: `${origin.workerId}:${bot.id}`,
    id: bot.id,
    kind: bot.coordinator ? 'coordinator' : 'private',
    name: bot.name,
    about: firstLine(bot.instructions),
    runsWith: describeModel(adapters, used.adapterId, used.model),
    worker: workerName(bot.coordinator ? coordinatorWorker : origin.workerId),
    state: 'ready',
    fixed: bot.coordinator ? fixedElsewhere(sources, bot) : undefined,
    audience: 'Only you',
    everywhere: bot.personal,
    bot,
    place: origin,
  };
}

function remoteRow({ reads, adapters, workerName }: BotSources, remote: RemoteBot): BotRow {
  const read = reads[placeKey(remote)];
  const bot = read?.data?.bots.find((b) => b.id === remote.botId && !b.removedAt);
  const worker = workerName(remote.workerId);
  const state = readState(read, !!bot);
  return {
    key: `${remote.workerId}:${remote.botId}`,
    id: remote.botId,
    kind: 'private',
    name: bot?.name ?? remote.name,
    about: bot ? firstLine(bot.instructions) : '',
    runsWith: bot ? describeModel(adapters, bot.adapterId, bot.model) : '',
    worker,
    state,
    blocked: state === 'loading' ? `Checking ${workerInSentence(worker)}…` : read?.failed,
    audience: 'Only you',
    everywhere: !!remote.personal,
    bot,
    place: { workerId: remote.workerId, projectId: remote.projectId },
    remote,
  };
}

function sharedAudience(bot: SharedBot, worker?: CloudWorker) {
  if (bot.audience === 'selected') {
    // The owner always belongs too.
    const chosen = bot.membershipIds.length + 1;
    return `${chosen} ${chosen === 1 ? 'member' : 'members'}`;
  }
  if (worker?.projectWide) return 'Everyone';
  const count = worker?.grantedMembershipIds?.length;
  return count ? `${count} ${count === 1 ? 'member' : 'members'}` : 'Members with access';
}

function sharedRow({ adapters, cloudWorkers }: BotSources, bot: SharedBot): BotRow {
  const worker = cloudWorkers.find((w) => w.id === bot.workerId);
  return {
    key: `shared:${bot.id}`,
    id: bot.id,
    kind: 'shared',
    name: bot.name,
    about: '',
    runsWith: describeModel(adapters, bot.adapterId, bot.model),
    worker: bot.workerName,
    state: worker?.retiredAt ? 'retired' : 'ready',
    audience: sharedAudience(bot, worker),
    everywhere: false,
    shared: bot,
  };
}

/** The coordinator first, then every other bot by name. */
export function botRows(sources: BotSources): BotRow[] {
  const own = sources.directory.bots.filter((b) => !b.shared && !b.removedAt).map((b) => ownRow(sources, b));
  const others = [
    ...own.filter((row) => row.kind !== 'coordinator'),
    ...sources.remote.map((b) => remoteRow(sources, b)),
    ...sources.shared.map((b) => sharedRow(sources, b)),
  ];
  others.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }));
  return [...own.filter((row) => row.kind === 'coordinator'), ...others];
}
