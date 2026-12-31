import { workerInSentence } from '@/lib/daemon/local-target';
import { useContext } from 'react';
import type { HomeConsult } from '@qlan-ro/mainframe-types';
import { mfToast } from '@/lib/toast';
import { openSessionById } from '@/lib/session-nav';
import { NativeSessionNavigation } from '../../chat/thread/native-session-navigation';
import { useOpenSession } from '../../sessions/open-session';
import type { ConsultLink } from '../placement/consult-links';
import { sharedKey, type SharedTarget } from './use-shared-consults';
import { openSharedSession } from '../../shared-bots/api';
import { workerLabel } from '../placement/worker-client';

/** A consult of a session; `link` when it ran on another worker. */
export type ConsultRow = HomeConsult & { link?: ConsultLink; shared?: SharedTarget };

export const consultKey = ({ chatId, link, shared, botId }: ConsultRow) =>
  shared ? sharedKey(botId, chatId) : link ? JSON.stringify([link.workerId, chatId]) : chatId;
export const creditOf = ({ name, link }: ConsultRow) =>
  link ? `${name} on ${workerInSentence(workerLabel(link.workerId))}` : name;

const files = (n: number) => (n === 0 ? 'no uncommitted files' : `${n} uncommitted file${n === 1 ? '' : 's'}`);

/** The checkout a build was sent against, exactly as read on its worker. */
export function BuildRevision({ link: { build, workerId } }: { link: ConsultLink }) {
  if (!build) return null;
  return (
    <p data-testid="consult-build-revision" className="text-meta text-muted-foreground">
      Sent to build {workerInSentence(workerLabel(workerId))} at{' '}
      <code className="font-mono">{build.commit.slice(0, 12)}</code>
      {build.branch && ` on ${build.branch}`}, {files(build.uncommitted)}
      {build.instead && `, chosen instead of ${build.instead.slice(0, 12)}`}
    </p>
  );
}

/** On the phone the app opens the bot's session over this one. */
export function useOpenConsult() {
  const native = useContext(NativeSessionNavigation);
  const openSession = useOpenSession();
  return ({ chatId, link, shared, botId }: ConsultRow) => {
    if (shared) return openSharedSession(shared.localId, botId, chatId);
    if (!link) return native ? native(chatId, 'consult') : void openSessionById(chatId);
    openSession({ workerId: link.workerId, projectId: link.projectId, chatId }).catch((error: unknown) =>
      mfToast.error('Couldn’t open the bot’s chat', {
        description: error instanceof Error ? error.message : undefined,
      }),
    );
  };
}
