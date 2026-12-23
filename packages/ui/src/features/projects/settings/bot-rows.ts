import type { AdapterInfo, BotDirectory, ProjectBot } from '@qlan-ro/mainframe-types';
import type { SharedBot } from '@qlan-ro/mainframe-client-core/api/cloud-bots';
import type { CloudWorker } from '@qlan-ro/mainframe-client-core/api/cloud-workers';
import type { Origin, RemoteBot } from '../placement/placement-store';

/** One line of the Bots table: what the bot is, its model, its worker and its audience. */
export interface BotRow {
  key: string;
  id: string;
  kind: 'coordinator' | 'private' | 'shared';
  name: string;
  about: string;
  provider?: string;
  providerName: string;
  model: string;
  worker: string;
  state: 'ready' | 'loading' | 'offline' | 'missing' | 'retired';
  /** Why the bot can't be edited now. */
  blocked?: string;
  /** Why the coordinator can't be replaced from here. */
  fixed?: string;
  audience: string;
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

export function describeModel(adapters: AdapterInfo[], adapterId?: string | null, model?: string | null) {
  if (!adapterId) return { providerName: 'Default provider', model: 'Default model' };
  const adapter = adapters.find((a) => a.id === adapterId);
  return {
    provider: adapterId,
    providerName: adapter?.name ?? adapterId,
    model: model ? (adapter?.models.find((m) => m.id === model)?.label ?? model) : 'Default model',
  };
}

function fixedElsewhere({ origin, coordinatorPinned, coordinatorWorker, workerName }: BotSources, bot: ProjectBot) {
  if (!coordinatorPinned || coordinatorWorker === origin.workerId) return undefined;
  const worker = workerName(coordinatorWorker);
  return `Your chat with ${bot.name} is on ${worker}. Switch to ${worker} to replace it.`;
}

const firstLine = (text: string) => text.trim().split('\n', 1)[0] || 'No instructions yet';

function ownRow(sources: BotSources, bot: ProjectBot): BotRow {
  const { origin, adapters, chatModel, workerName, coordinatorWorker } = sources;
  const used = chatModel(bot.chatId) ?? bot;
  return {
    key: `${origin.workerId}:${bot.id}`,
    id: bot.id,
    kind: bot.coordinator ? 'coordinator' : 'private',
    name: bot.name,
    about: bot.coordinator ? 'Coordinator' : firstLine(bot.instructions),
    ...describeModel(adapters, used.adapterId, used.model),
    worker: workerName(bot.coordinator ? coordinatorWorker : origin.workerId),
    state: 'ready',
    fixed: bot.coordinator ? fixedElsewhere(sources, bot) : undefined,
    audience: 'Only you',
    everywhere: !!bot.personal,
    bot,
    place: origin,
  };
}

function remoteRow({ reads, adapters, workerName }: BotSources, remote: RemoteBot): BotRow {
  const read = reads[placeKey(remote)];
  const bot = read?.data?.bots.find((b) => b.id === remote.botId && !b.removedAt);
  const model = bot ? describeModel(adapters, bot.adapterId, bot.model) : { providerName: '', model: '' };
  const worker = workerName(remote.workerId);
  const state = readState(read, !!bot);
  return {
    key: `${remote.workerId}:${remote.botId}`,
    id: remote.botId,
    kind: 'private',
    name: bot?.name ?? remote.name,
    about: bot ? firstLine(bot.instructions) : '',
    ...model,
    worker,
    state,
    blocked: state === 'loading' ? `Checking ${worker}…` : read?.failed,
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
    const chosen = (bot.membershipIds?.length ?? 0) + 1;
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
    about: 'Shared bot',
    ...describeModel(adapters, bot.adapterId, bot.model),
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
