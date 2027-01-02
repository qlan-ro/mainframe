import type { AskingAgent } from '../automations/data/use-automation-news';
import type { AutomationInteractionSummary, CredentialRequest } from '@qlan-ro/mainframe-types';
import { shownProjectName } from '@/store/project-names';
import type { CloudInvitation, CloudIssue, CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { CloudArtifact, CloudArtifactReview } from '@qlan-ro/mainframe-client-core/api/cloud-artifacts';
import { isChanged } from '../artifact-library/own-draft';
import type { OwnDraft } from '../projects/page/drafts';
import type { SharedLibrary } from '../projects/page/shared-library';
import type { WaitingBotChat } from '../shared-bots/listed-chats';
import { stoppedMoves, type Move, type StoppedOf } from '../session-moves/moves';
import type { WaitingHandOffs } from '../session-moves/waiting-hand-offs';
import type { Proposal } from '../projects/consults/use-pending-proposals';
import type { WorkerEntry } from '../sessions/runtime/worker-sessions';
import type { SessionItem } from '../sessions/view-model/chat-to-thread-custom';
import { sessionStatus } from '../sessions/view-model/session-status';

interface WaitingSession {
  kind: 'session';
  id: string;
  session: SessionItem;
  /** Its hand-off stopped. */
  stopped?: Move;
  /** Set when the session is on a worker other than the active one. */
  elsewhere?: { offline?: boolean; workerId: string; project?: string };
}

export type NeedsYouItem =
  | WaitingSession
  /** The person's own conversation with a shared bot. */
  | ({ kind: 'bot'; id: string } & WaitingBotChat)
  | { kind: 'automation'; id: string; interaction: AutomationInteractionSummary }
  /** An agent inside an automation's run asks something. */
  | ({ kind: 'agent'; id: string } & AskingAgent)
  | ({ kind: 'proposal'; id: string } & Proposal)
  /** A change to a stored credential, or the use of one, that this person has to approve, here or on `approveOn`. */
  | { kind: 'credential'; id: string; request: CredentialRequest; approveOn?: string | null }
  | { kind: 'review'; id: string; library: SharedLibrary; artifact: CloudArtifact; review: CloudArtifactReview }
  /** A chat a member hands to this person, until it is theirs. */
  | ({ kind: 'offer'; id: string } & WaitingHandOffs['offers'][number])
  | ({ kind: 'taken'; id: string } & WaitingHandOffs['taken'][number])
  | ({ kind: 'device'; id: string } & WaitingHandOffs['devices'][number])
  | ({ kind: 'held'; id: string } & WaitingHandOffs['held'][number])
  | { kind: 'conflict'; id: string; own: OwnDraft; project: CloudProject; latestVersion: number }
  | { kind: 'assigned'; id: string; project: CloudProject; issue: CloudIssue }
  /** One the owner sent. It waits on somebody else, so only the project's own page lists it. */
  | { kind: 'invitation'; id: string; project: CloudProject; invitation: CloudInvitation; expired: boolean };

export interface NeedsYouSources {
  sessions: readonly SessionItem[];
  /** Every loaded chat, also the tasks and bots' answers that `sessions` leaves out. */
  loaded?: readonly SessionItem[];
  /** Whether a session's hand-off stopped. */
  stoppedOf?: StoppedOf;
  elsewhere?: readonly WaitingSession[];
  botChats?: readonly WaitingBotChat[];
  interactions: readonly AutomationInteractionSummary[];
  agents?: readonly AskingAgent[];
  projects?: readonly CloudProject[];
  issues?: readonly CloudIssue[];
  libraries?: readonly SharedLibrary[];
  handOffs?: WaitingHandOffs;
  proposals?: readonly Proposal[];
  credentials?: readonly CredentialRequest[];
  /** The computer that approves `credentials`, when it isn't this one. */
  approveOn?: string | null;
  drafts?: readonly OwnDraft[];
}

const waitingSessions = (sessions: readonly SessionItem[], stoppedOf?: StoppedOf): WaitingSession[] =>
  sessions
    .map((session) => ({ kind: 'session' as const, id: session.id, session, stopped: stoppedOf?.(session) }))
    .filter(({ session, stopped }) => stopped || sessionStatus(session.custom) === 'needs-you');

/** Sessions that ask something on the other workers. */
export function waitingElsewhere(
  workers: Readonly<Record<string, WorkerEntry>>,
  active: string,
  moves: readonly Move[] = [],
): WaitingSession[] {
  return Object.entries(workers).flatMap(([workerId, { online, items, projects }]) =>
    workerId === active
      ? []
      : waitingSessions(items, stoppedMoves(moves, workerId)).map((item) => {
          const found = projects.find((p) => p.id === item.session.custom.projectId);
          const project = found && shownProjectName(workerId, found);
          return { ...item, id: `${workerId}:${item.id}`, elsewhere: { workerId, project, offline: !online } };
        }),
  );
}

function requestedReviews(libraries: readonly SharedLibrary[]): NeedsYouItem[] {
  return libraries.flatMap((library) =>
    library.reviews.flatMap((review): NeedsYouItem[] => {
      const artifact = library.artifacts.find((a) => a.id === review.artifactId);
      if (!artifact || review.reviewedAt || review.reviewerId !== library.project.membershipId) return [];
      return [{ kind: 'review', id: review.id, library, artifact, review }];
    }),
  );
}

function waitingHandOffs({ offers, taken, devices, held }: WaitingHandOffs): NeedsYouItem[] {
  return [
    ...offers.map((row) => ({ kind: 'offer' as const, id: row.offer.id, ...row })),
    ...taken.map((row) => ({ kind: 'taken' as const, id: row.held.offerId, ...row })),
    ...devices.map((row) => ({ kind: 'device' as const, id: row.offer.id, ...row })),
    ...held.map((row) => ({ kind: 'held' as const, id: row.offer.id, ...row })),
  ];
}

/** Drafts with the person's own changes whose artifact got a newer version since they were taken from it. */
function outdatedDrafts(libraries: readonly SharedLibrary[], drafts: readonly OwnDraft[]): NeedsYouItem[] {
  return drafts.flatMap((own): NeedsYouItem[] => {
    const { base } = own.draft;
    if (!isChanged(own.draft)) return [];
    const library = base && libraries.find(({ project }) => project.id === base.cloudProjectId);
    const latest = library?.artifacts.find((a) => a.id === base?.artifactId)?.latestVersion;
    if (!base || !library || latest === undefined || latest <= base.version) return [];
    return [{ kind: 'conflict', id: own.draft.id, own, project: library.project, latestVersion: latest }];
  });
}

export function assignedIssues(projects: readonly CloudProject[], issues: readonly CloudIssue[]) {
  return projects.flatMap((project) =>
    issues
      .filter((i) => i.projectId === project.id && i.assigneeId === project.membershipId && i.status !== 'done')
      .map((issue) => ({ project, issue })),
  );
}

/** Whether a listed credential request is all this session waits for, so one decision has one row. */
function waitsOnlyFor(
  requests: readonly CredentialRequest[],
  { id, remoteId, custom }: SessionItem,
  loaded: readonly SessionItem[],
): boolean {
  const own = remoteId ?? id;
  const asks = (chatId?: string | null) => !!chatId && requests.some(({ grant }) => grant?.chatId === chatId);
  if (custom.computerWaiting) return false;
  if (custom.delegatedWaiting) {
    const waiting = loaded.filter(
      ({ status, custom: its }) =>
        status !== 'archived' &&
        sessionStatus(its) === 'needs-you' &&
        (its.askedByChatId === own || (its.delegation && its.parentChatId === own)),
    );
    if (!waiting.length || !waiting.every((chat) => waitsOnlyFor(requests, chat, loaded))) return false;
  }
  return (!custom.hasPending || asks(own)) && (!custom.sideChatWaiting || asks(custom.sideChatId));
}

/** Everything waiting for this person. Stopped work comes first, then what teammates wait for, then their own tasks. */
export function needsYou(sources: NeedsYouSources): NeedsYouItem[] {
  const { sessions, elsewhere = [], interactions, projects = [], issues = [], libraries = [], drafts = [] } = sources;
  const { handOffs, botChats = [], proposals = [], credentials = [], approveOn, loaded = [] } = sources;
  return [
    ...waitingSessions(sessions, sources.stoppedOf).filter(
      ({ session, stopped }) => stopped || !waitsOnlyFor(credentials, session, loaded),
    ),
    ...elsewhere,
    ...botChats.map((chat) => ({ kind: 'bot' as const, id: chat.entry.id, ...chat })),
    ...credentials.map((request) => ({ kind: 'credential' as const, id: request.id, request, approveOn })),
    ...proposals.map((proposal) => ({ kind: 'proposal' as const, id: proposal.row.id, ...proposal })),
    ...interactions.map((interaction) => ({ kind: 'automation' as const, id: interaction.id, interaction })),
    ...(sources.agents ?? []).map((agent) => ({ kind: 'agent' as const, id: agent.chatId, ...agent })),
    ...requestedReviews(libraries),
    ...(handOffs ? waitingHandOffs(handOffs) : []),
    ...outdatedDrafts(libraries, drafts),
    ...assignedIssues(projects, issues).map((found) => ({ kind: 'assigned' as const, id: found.issue.id, ...found })),
  ];
}

/** Links the owner sent that nobody used, those past their date included. */
export function sentInvitations(project: CloudProject, sent: readonly CloudInvitation[], now: number): NeedsYouItem[] {
  return sent.map((invitation) => {
    const expired = Date.parse(invitation.expiresAt) <= now;
    return { kind: 'invitation', id: invitation.id, project, invitation, expired };
  });
}

/** The part of the list that belongs to one project on the active worker. */
export function neededIn(
  items: readonly NeedsYouItem[],
  localId: string,
  sharedId: string | undefined,
  runProject: (runId: string) => string | undefined,
) {
  return items.filter((item) => {
    if (item.kind === 'session') {
      const { noProject, projectId } = item.session.custom;
      return !item.elsewhere && !noProject && projectId === localId;
    }
    if (item.kind === 'bot') return item.localId === localId;
    if (item.kind === 'automation') return runProject(item.interaction.runId) === localId;
    if (item.kind === 'agent') return item.projectId === localId;
    if (item.kind === 'taken') return item.held.projectId === sharedId;
    if (item.kind === 'proposal') return !item.elsewhere && item.home.projectId === localId;
    if (item.kind === 'credential') return item.request.grant?.projectId === localId;
    return (item.kind === 'review' ? item.library.project.id : item.project.id) === sharedId;
  });
}
