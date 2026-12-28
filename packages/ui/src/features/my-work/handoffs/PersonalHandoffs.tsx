import { useMemo, useState, type ReactNode } from 'react';
import type { AssistantHandoff, ConsultDraft, HandoffMode } from '@qlan-ro/mainframe-types';
import { StateRow } from '@/features/shared/StateRow';
import { Segmented } from '@/components/ui/segmented';
import { BotMentionProvider, ConsultRefused, type BotMention } from '@/features/chat/composer/bot-mentions';
import { openSessionById } from '@/lib/session-nav';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { MY_WORK } from '@qlan-ro/mainframe-client-core/api/project-bots';
import { ConsultReceipt, type ConsultRow } from '../../projects/consults/ConsultReceipt';
import { useProjects } from '../../sessions/use-projects';
import { useHandoffs } from './use-handoffs';

const MODES: { value: HandoffMode; label: string; sending: string }[] = [
  { value: 'ask', label: 'Ask', sending: 'Asking the coordinator…' },
  { value: 'continue', label: 'Continue in project', sending: 'Starting a project session…' },
  { value: 'delegate', label: 'Delegate', sending: 'Delegating to the coordinator…' },
];

const toRow = (h: AssistantHandoff): ConsultRow => ({
  botId: h.projectId,
  handoff: MODES.find(({ value }) => value === h.mode)?.label,
  name: `${h.botName} in ${h.projectName}`,
  chatId: h.chatId,
  question: h.text,
});

function HandoffChoice({ value, onChange }: { value: HandoffMode; onChange: (mode: HandoffMode) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Segmented
        label="Hand off as"
        options={MODES.map((mode) => ({ id: mode.value, label: mode.label, testId: `handoff-${mode.value}` }))}
        value={value}
        onChange={onChange}
      />
      <span>Only this message goes to the project. Your conversation stays private.</span>
    </div>
  );
}

/** In Home: @mention a project's coordinator to hand it only the typed text. */
export function PersonalHandoffs({ conversation, children }: { conversation: string; children: ReactNode }) {
  const { projects } = useProjects();
  const [mode, setMode] = useState<HandoffMode>('ask');
  const [selected, setSelected] = useState<string>();
  const { rows, failed, retry, send } = useHandoffs(conversation);
  const bots = useMemo<BotMention[]>(
    () => projects.map((p) => ({ id: p.id, name: p.name, shared: false, description: 'Project coordinator' })),
    [projects],
  );
  async function handOff(projectId: string, text: string, draft?: ConsultDraft) {
    if (draft) throw new ConsultRefused('Remove the draft. Only the typed text can be handed off.');
    const chatId = await send(projectId, mode, text);
    if (!chatId) return;
    setSelected(chatId);
    if (mode === 'continue') openSessionById(chatId);
  }
  const history = useMemo(() => rows.map(toRow), [rows]);
  const current = history.find((row) => row.chatId === selected) ?? history[0];
  return (
    <BotMentionProvider
      bots={bots}
      scope={{ workerId: getActiveDaemon().id, projectId: MY_WORK }}
      onConsult={handOff}
      choice={<HandoffChoice value={mode} onChange={setMode} />}
      sending={MODES.find((m) => m.value === mode)?.sending}
    >
      {failed && (
        <StateRow
          state="failed"
          message="Couldn’t load project handoffs"
          reason="The worker didn’t answer"
          onRetry={retry}
          testId="handoff-reload"
        />
      )}
      {current && <ConsultReceipt key={current.chatId} consult={current} history={history} select={setSelected} />}
      {children}
    </BotMentionProvider>
  );
}
