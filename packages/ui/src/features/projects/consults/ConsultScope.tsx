import { useMemo, useState, type ReactNode } from 'react';
import type { BotDirectory, ConsultDraft, FileReference, ProjectBot } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { BotMentionProvider, ConsultRefused } from '@/features/chat/composer/bot-mentions';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { useDaemonPort } from '../../sessions/runtime/daemon-port-context';
import { isMacBuild } from '../placement/mac-build';
import { sendRemoteConsult } from '../placement/remote-consult';
import { useMacBuild } from '../placement/use-mac-build';
import { ConsultReceipt, consultKey, type ConsultRow } from './ConsultReceipt';
import { HandoffProposals } from './HandoffProposals';
import { remoteMentionId, useConsults, useRemoteSpecialists } from './use-home-consults';
import { useLocalConsult } from './use-local-consult';
import { useSharedConsults } from './use-shared-consults';

interface ScopeProps {
  children: ReactNode;
  conversation: string;
  projectId: string;
}

type Coord = ScopeProps & { bots: ProjectBot[]; coordinator: string };

function Coordinator({ children, ...props }: Coord) {
  const worker = getActiveDaemon();
  const port = useDaemonPort();
  const home = { workerId: worker.id, projectId: props.projectId, chatId: props.conversation };
  const { history: privateHistory, add, failed, unavailable, retry } = useConsults(port, home);
  const remote = useRemoteSpecialists(home);
  const [selected, setSelected] = useState<string>();
  const shared = useSharedConsults(home, setSelected);
  const history = [...privateHistory, ...shared.history];
  const current = history.find((c) => consultKey(c) === selected) ?? history[0];
  const sent = (row: ConsultRow) => {
    add(row);
    setSelected(consultKey(row));
  };
  const local = useLocalConsult(props, sent);
  const mentions = useMemo(
    () => [...props.bots, ...remote.mentions, ...shared.mentions],
    [props.bots, remote.mentions, shared.mentions],
  );
  const build = useMacBuild(home);
  async function consult(botId: string, question: string, draft?: ConsultDraft, file?: FileReference) {
    const placed = remote.bots.find((b) => remoteMentionId(b) === botId);
    if (!placed) return local.consult(botId, question, draft, file);
    if (file) throw new ConsultRefused('A file reference goes only to a bot on this worker.');
    const row =
      !draft && isMacBuild(home, placed, question)
        ? await build.send(placed, question)
        : await sendRemoteConsult(home, placed, question, draft);
    if (worker === getActiveDaemon()) sent(row);
  }
  return (
    <BotMentionProvider
      bots={mentions}
      scope={{ workerId: worker.id, projectId: props.projectId }}
      onConsult={consult}
      onSharedConsult={shared.send}
      fileReferences
      loadDrafts={local.loadDrafts}
      choice={build.panel}
      cancelReview={build.cancel}
      sending={build.sending}
    >
      <div className="max-h-[40%] shrink-0 overflow-y-auto">
        {failed && (
          <Button data-testid="consult-reload" variant="ghost" onClick={retry}>
            Couldn’t load consults. Try again
          </Button>
        )}
        {unavailable.length > 0 && (
          <Button data-testid="remote-consult-reload" variant="ghost" onClick={retry}>
            Consults on {unavailable.join(', ')} are unavailable. Try again
          </Button>
        )}
        <HandoffProposals port={port} home={home} coordinator={props.coordinator} started={sent} />
        {current && (
          <ConsultReceipt key={consultKey(current)} consult={current} history={history} select={setSelected} />
        )}
      </div>
      {children}
    </BotMentionProvider>
  );
}

/** Lets a project conversation ask bots. Today only the coordinator's can. */
export function ConsultScope({
  conversation,
  projectId,
  directory,
  children,
}: ScopeProps & { directory?: BotDirectory }) {
  const coordinator = directory?.bots.find((b) => b.coordinator && b.chatId === conversation);
  if (!directory || !coordinator) return children;
  return (
    <Coordinator
      key={JSON.stringify([getActiveDaemon().id, projectId, conversation])}
      conversation={conversation}
      projectId={projectId}
      coordinator={coordinator.name}
      bots={directory.bots.filter((b) => !b.coordinator)}
    >
      {children}
    </Coordinator>
  );
}
