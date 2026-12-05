/**
 * Another agent's work inside this transcript: what it was asked, its steps as
 * rows, what it answered. Everything else its transcript holds (an error, a
 * system message, a follow-up with its images) is drawn by the component that
 * draws it in a chat, in its place. Only the message the Prompt block already
 * shows is left out.
 */
import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { ReadonlyThreadProvider, ThreadPrimitive } from '@assistant-ui/react';
import { toAuiMessages } from '../../view-model/aui-bridge';
import { useMessageId, useMessageSelector } from '../../view-model/message-data';
import type { TranscriptMessage } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import { buildTurns } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/build-turns';
import { draftKey } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/turn-drafts';
import { NestedFailedOpen } from './use-failed-open';
import { useNestedLiveChildren } from './use-live-children';
import { taskResultsIn } from '@qlan-ro/mainframe-client-core/transcript/markers/task-results';
import { messageMeta, messageUnits } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/turn-units';
import type {
  LoadedSkill,
  TurnModel,
  TurnScope,
  TurnUnit,
} from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/types';
import { visibleMessageText } from '@qlan-ro/mainframe-client-core/transcript/markers/message-markers';
import { parseAgentMessage } from '@qlan-ro/mainframe-client-core/transcript/markers/agent-message';
import { boundedMessageComponents } from '../bounded-messages';
import { MessageRenderBoundary } from '../MessageRenderBoundary';
import { AgentMessageCard } from '../AgentMessageCard';
import { AssistantMessage } from '../AssistantMessage';
import { NestedTranscriptProvider } from '../nested-transcript-context';
import type { AgentOutcome } from './agent-outcome';
import { FilePreviewMessage } from '../../links/FilePreview';
import { Prose } from './Prose';
import { StepList } from './StepList';
import { NestedTranscriptScope, useTranscriptScope, type NestedScope } from './transcript-scope';
import { NestedSkills } from './turn-context';
import { NestedProgress, NestedTurnsProvider, useNestedSlice } from './nested-turns';
import { roundEnd } from './subagent-result-round';
import { bareView, normal, resultView } from './agent-result-view';

export function Block({
  label,
  tone,
  testId,
  children,
}: {
  label: string;
  tone?: 'fail';
  testId?: string;
  children: ReactNode;
}) {
  return (
    <div data-testid={testId} className="my-0.5 min-w-0">
      <div
        className={
          tone === 'fail' ? 'mf-tr-meta font-medium text-fail' : 'mf-tr-meta font-medium text-muted-foreground'
        }
      >
        {label}
      </div>
      <div className="text-sm text-foreground">{children}</div>
    </div>
  );
}

export interface AgentStepsProps extends Omit<NestedScope, 'live' | 'cancelled'> {
  messages: readonly TranscriptMessage[];
  outcome: AgentOutcome;
  prompt?: string;
  promptLabel?: string;
  promptFromChatId?: string;
  /** What came back through the call or a delivered message. */
  result?: string;
  /** Drawn in place of `result`'s text: one the daemon cut short, with the rest on request. */
  resultBody?: ReactNode;
  /** Between the steps and the result: a pending request, an earlier-messages line. */
  before?: ReactNode;
  after?: ReactNode;
  /** The steps alone: what was asked and what came back are shown around them. */
  bare?: boolean;
  /** The held steps stop before the agent's end (its newest pages were dropped): none of them is its answer. */
  endsEarly?: boolean;
  startsLate?: boolean;
  previewSteps?: number;
  earlierSteps?: ReactNode;
  resultRound?: 'initial' | 'resume';
}

function rawUserText(message: TranscriptMessage): string {
  return visibleMessageText(message.content.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n'));
}

function userText(message: TranscriptMessage): string {
  const text = rawUserText(message);
  return parseAgentMessage(text)?.body ?? text;
}

/** A user message that says nothing but its text: no image, attachment or card is lost with it. */
function onlyText(message: TranscriptMessage): boolean {
  const meta = messageMeta(message);
  return (
    message.content.every((part) => part.type === 'text') &&
    !message.attachments?.length &&
    !meta?.reviewComment &&
    !meta?.command &&
    !meta?.error
  );
}

/** The message that says what the Prompt block shows. A bounded window may start long after it. */
function promptMessage(
  messages: readonly TranscriptMessage[],
  prompt: string | undefined,
): TranscriptMessage | undefined {
  const first = messages.find((message) => message.role === 'user');
  if (!first || !onlyText(first)) return undefined;
  if (prompt) return normal(userText(first)) === normal(prompt) ? first : undefined;
  return first === messages[0] && !taskResultsIn(first).length ? first : undefined;
}

interface Nested {
  readonly units: ReadonlyMap<string, readonly TurnUnit[]>;
  /** Messages another element of this transcript shows. */
  readonly absorbed: ReadonlySet<string>;
  readonly skills: ReadonlyMap<string, LoadedSkill>;
  readonly answer: ReadonlySet<TurnUnit>;
  /** The answer's texts, in order. */
  readonly answerTexts: readonly string[];
}

/**
 * The agent's answer is the text its stamps call the answer in its last round up to `end`: the latest round its
 * stamped steps name after the last prompt (a Codex card reopens with no prompt between rounds, and an earlier
 * round's late step can come after a later round's).
 */
function nest(messages: readonly TranscriptMessage[], scope: TurnScope, end: number, model: TurnModel): Nested {
  const units = new Map(messages.map((message) => [message.id, messageUnits(message, scope)]));
  let start = end;
  while (start > 0 && messages[start - 1]!.role !== 'user') start--;
  const tail = messages.slice(start, end).flatMap((message) => units.get(message.id)!);
  const last = tail.reduce<TurnUnit['stamp']>(
    (latest, { stamp }) => (stamp && (!latest || (stamp.round ?? 0) >= (latest.round ?? 0)) ? stamp : latest),
    undefined,
  );
  const round = last && draftKey(last);
  // A picture the agent answered with stays among its steps; only text moves to the Result block.
  const answer = new Set(
    tail.filter(({ part, stamp }) => part.type === 'text' && stamp?.role === 'answer' && draftKey(stamp) === round),
  );
  const answerTexts = tail.flatMap((unit) => (answer.has(unit) && unit.part.type === 'text' ? [unit.part.text] : []));
  return { units, absorbed: model.absorbed, skills: model.skills, answer, answerTexts };
}

interface NestedView {
  /** The steps a message of the agent's contributes. */
  readonly steps: ReadonlyMap<string, readonly TurnUnit[]>;
  readonly hidden: ReadonlySet<string>;
  readonly attributedPromptId?: string;
  readonly beforePreview?: ReadonlySet<string>;
}
/** Keeps the newest `limit` steps; messages before the first kept step move behind the earlier-steps line. */
function previewView(view: NestedView, limit?: number): { view: NestedView; hasEarlier: boolean } {
  if (limit === undefined) return { view, hasEarlier: false };
  const steps = [...view.steps];
  const visible = steps.flatMap(([id, units]) => (view.hidden.has(id) ? [] : units));
  if (visible.length <= limit) return { view, hasEarlier: false };
  const latest = new Set(visible.slice(-limit));
  const beforePreview = new Set<string>();
  let reachedPreview = false;
  const shown = steps.map(([id, units]) => {
    const kept = units.filter((unit) => latest.has(unit));
    reachedPreview ||= kept.length > 0;
    if (!reachedPreview && id !== view.attributedPromptId) beforePreview.add(id);
    return [id, kept] as const;
  });
  return { view: { ...view, steps: new Map(shown), beforePreview }, hasEarlier: true };
}

const View = createContext<NestedView>({ steps: new Map(), hidden: new Set() });

function useShown(): { id: string; view: NestedView; shown: boolean } {
  const id = useMessageId();
  const view = useContext(View);
  return { id, view, shown: !view.hidden.has(id) && !view.beforePreview?.has(id) };
}

function NestedUser() {
  const { id, view, shown } = useShown();
  if (!shown) return null;
  const message = <boundedMessageComponents.UserMessage />;
  return id === view.attributedPromptId ? <div data-testid="chat-agent-prompt">{message}</div> : message;
}
function NestedSystem() {
  return useShown().shown ? <boundedMessageComponents.SystemMessage /> : null;
}
function NestedAssistant() {
  const { id, view } = useShown();
  const failed = useMessageSelector((message) => Boolean(messageMeta(message)?.errorText));
  const { record, shown } = useNestedSlice(id);
  if (view.beforePreview?.has(id)) return null;
  return (
    <MessageRenderBoundary>
      {record}
      {failed ? <AssistantMessage /> : shown && <StepList units={view.steps.get(id) ?? []} />}
    </MessageRenderBoundary>
  );
}
const components = { UserMessage: NestedUser, AssistantMessage: NestedAssistant, SystemMessage: NestedSystem };

function usePromptView(
  { messages, prompt, bare, startsLate, previewSteps }: AgentStepsProps,
  nested: Nested,
  own: boolean,
) {
  return useMemo(() => {
    const first = startsLate || (bare && !prompt) ? undefined : promptMessage(messages, prompt);
    const attributedPromptId = first && parseAgentMessage(rawUserText(first)) ? first.id : undefined;
    const asked = attributedPromptId ? '' : prompt || (first ? userText(first) : '');
    const steps = [...nested.units].map(
      ([id, units]) => [id, own ? units.filter((unit) => !nested.answer.has(unit)) : units] as const,
    );
    const hidden = new Set(nested.absorbed);
    if (first && !attributedPromptId) hidden.add(first.id);
    return { asked, ...previewView({ steps: new Map(steps), hidden, attributedPromptId }, previewSteps) };
  }, [messages, prompt, bare, startsLate, previewSteps, nested, own]);
}

function StepPrompt({ props, asked }: { props: AgentStepsProps; asked: string }) {
  if (!asked || props.bare) return null;
  if (props.promptFromChatId && props.prompt) {
    return (
      <div data-testid="chat-agent-prompt" className="flex min-w-0 flex-col">
        <AgentMessageCard
          messageId={props.toolCallId}
          parsed={{ type: 'agent-message', message: { fromChatId: props.promptFromChatId, kind: 'task', body: asked } }}
        />
      </div>
    );
  }
  return (
    <Block label={props.promptLabel ?? 'Prompt'} testId="chat-agent-prompt">
      <Prose text={asked} />
    </Block>
  );
}

function Steps(props: AgentStepsProps) {
  const { messages, outcome, prompt, result = '', bare, endsEarly = false, startsLate, resultRound } = props;
  const scope = useTranscriptScope();
  const isRunning = outcome === 'going';
  const model = useMemo(() => buildTurns(messages, { ...scope, isRunning }), [messages, scope, isRunning]);
  const children = useNestedLiveChildren(model);
  const disclosure = useMemo(() => ({ model, children }), [model, children]);
  const end = resultRound
    ? roundEnd(messages, resultRound, prompt, (message) => normal(userText(message)), startsLate, endsEarly)
    : endsEarly
      ? 0
      : messages.length;
  const nested = useMemo(() => nest(messages, scope, end, model), [messages, scope, end, model]);
  const auiMessages = useMemo(() => toAuiMessages(messages), [messages]);
  const { text, own, delivered, label } = bare
    ? bareView(nested.answerTexts, result)
    : resultView(outcome, nested.answerTexts, result);
  const { asked, view, hasEarlier } = usePromptView(props, nested, own);
  const answerMessageId = own && !delivered ? nested.answer.values().next().value?.messageId : undefined;
  return (
    <NestedTurnsProvider model={model} liveChildren={children}>
      <div data-testid="chat-agent-steps" className="flex min-w-0 flex-col">
        <StepPrompt props={props} asked={asked} />
        {props.before}
        {hasEarlier && props.earlierSteps}
        <View.Provider value={view}>
          <NestedSkills.Provider value={nested.skills}>
            <ReadonlyThreadProvider messages={auiMessages}>
              <NestedFailedOpen.Provider value={disclosure}>
                <ThreadPrimitive.Messages components={components} />
              </NestedFailedOpen.Provider>
            </ReadonlyThreadProvider>
            {isRunning && (
              <NestedProgress
                messages={messages}
                model={model}
                liveChildren={children}
                pendingToolIds={scope.pendingToolIds}
              />
            )}
          </NestedSkills.Provider>
        </View.Provider>
        {props.after}
        {text && (
          <Block label={label} tone={label === 'Error' ? 'fail' : undefined} testId="chat-agent-result">
            <FilePreviewMessage.Provider value={answerMessageId}>
              {delivered && props.resultBody ? props.resultBody : <Prose text={text} />}
            </FilePreviewMessage.Provider>
          </Block>
        )}
      </div>
    </NestedTurnsProvider>
  );
}

export function AgentSteps(props: AgentStepsProps) {
  const { messageId, toolCallId, chatId, pendingToolIds } = props;
  return (
    <NestedTranscriptScope
      messageId={messageId}
      toolCallId={toolCallId}
      chatId={chatId}
      pendingToolIds={pendingToolIds}
      live={props.outcome === 'going'}
      cancelled={props.outcome === 'stopped'}
    >
      <NestedTranscriptProvider>
        <Steps {...props} />
      </NestedTranscriptProvider>
    </NestedTranscriptScope>
  );
}
