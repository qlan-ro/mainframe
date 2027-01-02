import { invitationName } from '../cloud-team/invitation-names';
import { workerInSentence } from '@/lib/daemon/local-target';
import type { ReactNode } from 'react';
import { approveText } from '@qlan-ro/mainframe-client-core/computer/notice';
import { formatShortDate, memberNameByMembership } from '../cloud-team/cloud-errors';
import { RequestTitle } from '../credentials/RequestTitle';
import { stoppedText } from '../session-moves/moves';
import type { IncomingOffer } from '../session-moves/offers';
import type { SessionCustom } from '../sessions/view-model/chat-to-thread-custom';
import { sessionStatus } from '../sessions/view-model/session-status';
import { botChatTitle } from '../shared-bots/listed-chats';
import type { NeedsYouItem } from './needs-you';
import { permissionAsk } from './request-text';

export interface Names {
  /** A project on the active worker. */
  local: (projectId: string) => string | undefined;
  /** The id of the project an automation run belongs to, once known. */
  run: (runId: string) => string | undefined;
  worker: (workerId: string) => string;
}

export interface NeedsYouText {
  title: ReactNode;
  /** What is asked of the person, a session's request in full. */
  ask: string;
  project?: string;
}

const offerAsk = ({ offer, from }: IncomingOffer) =>
  offer.status === 'pending' ? `${from} handed you this session` : `Finish taking over from ${from}`;

export function requestAsk(reason: SessionCustom['waitingReason'], text: string | undefined): string | undefined {
  if (reason === 'plan') return 'Plan ready to review';
  if (reason === 'question') return text ? `Asks: ${text}` : 'Question';
  if (reason === 'permission') return text ? permissionAsk(text) : 'Permission';
  return text;
}

function sessionAsk({ session, elsewhere, stopped }: Extract<NeedsYouItem, { kind: 'session' }>, names: Names): string {
  const where = elsewhere && workerInSentence(names.worker(elsewhere.workerId));
  if (elsewhere?.offline) return names.worker(elsewhere.workerId) + ' is offline';
  const { computerWaiting, hasPending } = session.custom;
  if (stopped && sessionStatus(session.custom) !== 'needs-you')
    return where ? `${where} · ${stoppedText(stopped)}` : stoppedText(stopped);
  if (computerWaiting && !hasPending) return approveText(computerWaiting, where ? `${where}’s` : 'the Mac’s');
  const { waitingReason, waitingText } = session.custom;
  const ask = requestAsk(waitingReason, waitingText);
  if (ask) return where ? `${where} · ${ask}` : ask;
  return where ? `Waiting for you on ${where}` : 'Waiting for your answer';
}

export function describeNeed(item: NeedsYouItem, names: Names): NeedsYouText {
  switch (item.kind) {
    case 'session': {
      const { session, elsewhere } = item;
      const { noProject, projectId } = session.custom;
      const project = elsewhere ? elsewhere.project : names.local(projectId);
      return {
        title: session.title || 'Untitled session',
        ask: sessionAsk(item, names),
        project: noProject ? 'No project' : project,
      };
    }
    case 'bot':
      return {
        title: botChatTitle(item.entry, true),
        ask: 'Waiting for your answer',
        project: names.local(item.localId),
      };
    case 'automation': {
      const projectId = names.run(item.interaction.runId);
      const project = projectId && names.local(projectId);
      return { title: item.interaction.title, ask: 'Automation waiting for you', project };
    }
    case 'agent':
      return {
        title: item.automationName,
        ask: requestAsk(item.reason, item.text) ?? 'Waiting for your answer',
        project: (item.projectId && names.local(item.projectId)) || undefined,
      };
    case 'proposal':
      return {
        title: item.row.question,
        ask: `${item.coordinator} proposes asking ${item.row.name}`,
        project: item.project,
      };
    case 'credential':
      return {
        title: <RequestTitle request={item.request} />,
        ask: item.approveOn ? `Approve this on ${item.approveOn}` : 'Waiting for your approval',
        project: item.request.grant?.projectName,
      };
    case 'review': {
      const { library, artifact, review } = item;
      const from = memberNameByMembership(library.members, review.authorId);
      return {
        title: `${artifact.title} v${review.version}`,
        ask: `${from} asked for your review`,
        project: library.project.name,
      };
    }
    case 'offer':
      return { title: item.offer.title, ask: offerAsk(item), project: item.project.name };
    case 'taken':
      return { title: item.held.title, ask: 'Yours now, not opened yet', project: item.project?.name };
    case 'device':
      return { title: item.offer.title, ask: `Check ${item.to}’s new device`, project: item.project.name };
    case 'held':
      return { title: item.offer.title, ask: `${item.to} accepted, but it can’t go yet`, project: item.project.name };
    case 'conflict':
      return {
        title: item.own.draft.title,
        ask: `v${item.latestVersion} is newer than your draft`,
        project: item.project.name,
      };
    case 'assigned':
      return { title: item.issue.title, ask: 'Assigned to you', project: item.project.name };
    case 'invitation':
      return {
        title:
          invitationName(item.project.membershipId, item.invitation.id) ||
          (item.expired ? 'An invitation link expired' : 'An invitation link is unused'),
        ask: `${item.expired ? 'Expired' : 'Expires'} ${formatShortDate(item.invitation.expiresAt)}`,
        project: item.project.name,
      };
  }
}
