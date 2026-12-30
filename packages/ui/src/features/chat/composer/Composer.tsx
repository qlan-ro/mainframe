'use client';
import { OfflineWorker } from '@/features/daemon/OfflineWorker';
import { useIsConnected } from '@/app/ConnectionStatusContext';

/**
 * Composer shell — one card over the native `ComposerPrimitive`, with a strip
 * tucked behind its top edge (K1, K2). The bare row under it is the footer's
 * (`BottomStrip`): a chat with no composer has it too.
 *
 * Native ~90%: Root/Input own the draft + submit. The card holds, top to
 * bottom, the queue (C10), the draft's cards, the field, and
 * the toolbar: `+` and permissions on the left; the context ring, model and
 * one Send or Stop button on the right (C4).
 *
 * Mounted in the thread's sticky footer, a plain div. It is deliberately not
 * `ThreadPrimitive.ViewportFooter`, whose height aui would count as "at bottom"
 * for the scroll-to-bottom button (see `ChatThreadViewport`).
 */
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { ComposerPrimitive, useAuiState } from '@assistant-ui/react';
import { InputGroup, InputGroupAddon } from '@/components/ui/input-group';
import { cn } from '@/lib/utils';
import { ComposerToolbar, type ComposerToolbarHandle } from './config-toolbar/ComposerToolbar';
import { ComposerContext } from './config-toolbar/ComposerContext';
import { SecondChat } from './second-chat';
import { BottomStrip } from './strips/BottomStrip';
import { ComposerCardProvider } from './composer-card-context';
import { ComposerAddMenu } from './attachments/ComposerAddMenu';
import { useLongTextPaste } from './attachments/use-long-text-paste';
import { ComposerAttachments } from './attachments/ComposerAttachmentStrip';
import { useActiveThreadId } from '../runtime/use-active-thread-id';
import { KnowledgeAudience } from '@/features/projects/KnowledgeAudience';
import { ComposerTriggers } from './triggers/ComposerTriggers';
import { ComposerField, useChipFieldBridge } from './composer-field';
import { QueuedRows } from './queue/QueuedRows';
import { BotMentionNotice } from './BotMentionNotice';
import { useSetAside } from './unsent/SetAside';
import { useNotesTyping } from './use-notes-typing';
import { useRecipientAsk } from './use-recipient';
import { useBotLook } from '../messages/bot/bot-look';
import { useSubmitBotMention } from './use-submit-bot-mention';
import { useSubmitComposition } from './send/use-submit-composition';
import { useWordsToTask } from './send/use-words-to-task';
import { SendControls } from './send/SendControls';
import { isAskSide, type SendKeys } from './send/send-keys';
import { runningHint, WAITING_HINT } from './send/delivery-hint';
import { useBusyWith } from './send/use-busy-with';
import { useCanSteer, useEnterMode } from './send/use-enter-mode';
import { useWaitsOnAnswer } from './send/use-waits-on-answer';
import { isMacPlatform } from '@/features/shortcuts/platform';
import { ComputerStrip } from './strips/ComputerRow';
import { PastedKeyNotice } from '@/features/credentials/pasted-key/PastedKeyNotice';
import { usePastedKey } from '@/features/credentials/pasted-key/use-pasted-key';
import { TopStrip } from './strips/TopStrip';
import {
  ComposerVoiceButton,
  ComposerVoicePanel,
  useDictationButtons,
  useVoiceField,
} from '@/features/voice/ComposerVoice';

const RecipientAsk = createContext<string | undefined>(undefined);

/** Every project and worker change passes through here at boot, so only the text it ends in reaches the card. */
function RecipientAskProvider({ children }: { children: ReactNode }) {
  return <RecipientAsk value={useRecipientAsk()}>{children}</RecipientAsk>;
}

const SECOND_CARD = 'rounded-tile bg-foreground/5 focus-within:bg-card';
const SECOND_TOOLBAR = '[&_button]:h-6 [&_button]:text-xs [&_button[data-size^=icon]]:w-6 [&_button.rounded-full]:w-6';

/** What an empty field says (C7). While the agent works it is the only place the delivery choice shows (C9). */
function usePlaceholder(side: boolean): string {
  const busy = useBusyWith();
  const started = useAuiState((s) => s.thread.messages.length > 0);
  const enter = useEnterMode();
  const canSteer = useCanSteer();
  const waiting = useWaitsOnAnswer();
  const ask = useContext(RecipientAsk);
  if (side && !waiting && !busy)
    return started ? 'Reply in the side chat…' : 'Ask on the side, @ to mention, / for actions';
  if (waiting && !ask) return WAITING_HINT;
  if (ask) return ask;
  if (busy) return runningHint(enter, canSteer, isMacPlatform(), busy);
  return started ? 'Reply to the agent…' : 'Ask anything, @ to mention, / for actions';
}

export function Composer({
  variant = 'main',
  needsProject = false,
}: { needsProject?: boolean; variant?: 'main' | 'side' } = {}) {
  const [card, setCard] = useState<HTMLElement | null>(null);

  return (
    <ComposerCardProvider value={card}>
      <div data-testid="chat-composer-frame" className="@container/composer flex min-h-0 min-w-0 flex-col">
        {variant === 'side' ? <ComputerStrip /> : <TopStrip />}
        <OfflineWorker />
        <RecipientAskProvider>
          <ComposerCard needsProject={needsProject} variant={variant} cardRef={setCard} />
        </RecipientAskProvider>
      </div>
    </ComposerCardProvider>
  );
}

function ComposerCard({
  needsProject,
  variant,
  cardRef,
}: {
  needsProject: boolean;
  variant: 'main' | 'side';
  cardRef: (element: HTMLFormElement | null) => void;
}) {
  const second = useContext(SecondChat);
  // One line that grows. A workspace tab has no name to keep the model and permissions behind.
  const line = useBotLook() !== null && !second;
  const threadId = useActiveThreadId();
  const canSend = useIsConnected() && !needsProject;
  const send = useSubmitComposition();
  const longTextPaste = useLongTextPaste(threadId);
  const typing = useNotesTyping();
  const cardBody = useRef<HTMLDivElement>(null);
  const preferred = useEnterMode();
  const waiting = useWaitsOnAnswer();
  // A turn that waits on an answer reads nothing until it has it.
  const canSteer = useCanSteer() && !waiting;
  const words = useVoiceField();
  const dictation = useDictationButtons();
  const voice = variant !== 'side' && words;
  const placeholder = usePlaceholder(variant === 'side');
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const toolbarRef = useRef<ComposerToolbarHandle>(null);
  const chipField = useChipFieldBridge();
  const pasted = usePastedKey(threadId, { textarea: textareaRef, bridge: chipField });
  const setAside = useSetAside(cardBody, { textarea: textareaRef, bridge: chipField });
  const { submit, pending, failure } = useSubmitBotMention(chipField, send);
  useWordsToTask(textareaRef, chipField);
  const cyclePermission = useCallback(() => toolbarRef.current?.cyclePermission(), []);

  // Enter. The native ComposerPrimitive.Input gates it off while running
  // unless `thread.capabilities.queue` is set — and that is false for us
  // because we use the daemon-backed queue, not assistant-ui's own. So the key
  // is handled here: submit() routes through append() → onNew →
  // controller.sendMessage, which queues the message or hands it to the agent
  // at once. ⌥↵ does the other of the two (C9), unless the agent only queues.
  // The mode goes along with nothing running too: Codex sub-agents that
  // outlive their turn hold a queued message, and this window may not know.
  const sendFromKeyboard = useCallback(
    (keys: SendKeys) => {
      if (!canSend) return;
      const steer = canSteer && (preferred === 'steer') !== keys.altKey;
      try {
        submit(isAskSide(keys) ? 'side' : steer ? 'steer' : 'queue');
      } catch (err) {
        console.warn('[composer] keyboard send failed', err);
      }
    },
    [submit, preferred, canSteer, canSend],
  );
  const handleInputKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.nativeEvent.isComposing || e.defaultPrevented) return;
      if (e.key === 'Tab' && e.shiftKey) {
        e.preventDefault();
        toolbarRef.current?.cyclePermission();
        return;
      }
      if (e.key !== 'Enter' || (e.shiftKey && !isAskSide(e))) return;
      e.preventDefault();
      sendFromKeyboard(e);
    },
    [sendFromKeyboard],
  );

  const addMenu = (
    <ComposerAddMenu
      textareaRef={textareaRef}
      onSetAside={setAside}
      onAskSide={canSend ? () => submit('side') : undefined}
      onOpenMention={chipField?.openMention}
    />
  );
  const botNotice = <BotMentionNotice bridge={chipField} pending={pending} failure={failure} />;
  return (
    <>
      {pasted && <PastedKeyNotice pasted={pasted} attach={longTextPaste.attachLong} />}
      <ComposerTriggers textareaRef={textareaRef} lexical={chipField}>
        <ComposerPrimitive.Root
          {...longTextPaste.handlers}
          ref={cardRef}
          data-testid="chat-composer"
          data-focus-home="[data-mf-composer-input]"
          onSubmit={(e) => {
            // Load-bearing, not boilerplate: aui composes its own onSubmit
            // (which calls composer.send()) with ours via checkForDefaultPrevented,
            // so dropping this preventDefault double-sends every Enter.
            e.preventDefault();
            if (canSend) submit(canSteer ? preferred : 'queue');
          }}
          className={cn(
            'relative z-1 min-h-0 min-w-0 overflow-y-auto transition-colors',
            second ? SECOND_CARD : 'rounded-[16px] bg-card shadow-card',
            'has-[[data-slot=input-group-control]:focus-visible]:focus-line-inset has-[textarea:focus-visible]:focus-line-inset',
            chipField && 'has-[[contenteditable=true]:focus-visible]:focus-line-inset',
          )}
        >
          <ComposerPrimitive.AttachmentDropzone asChild>
            <InputGroup
              {...typing}
              ref={cardBody}
              data-testid="composer-dropzone"
              showControlFocus={false}
              className={cn(
                'items-stretch rounded-[inherit] border-0 text-foreground shadow-none dark:bg-transparent',
                second
                  ? 'px-2 pt-1.5 pb-1'
                  : 'px-3 pt-2.5 pb-2 @max-[400px]/composer:px-2 @max-[400px]/composer:pt-2 @max-[400px]/composer:pb-1.5',
                'data-[dragging]:bg-sidebar-selection data-[dragging]:ring-2 data-[dragging]:ring-primary data-[dragging]:ring-inset',
              )}
            >
              <InputGroupAddon
                align="block-start"
                focusControl={chipField?.focus}
                className={cn(
                  'block p-0 text-sm text-inherit font-normal [&_button]:cursor-default',
                  line && 'px-1 empty:hidden',
                )}
              >
                {variant !== 'side' && <ComposerVoicePanel />}
                <QueuedRows />
                <KnowledgeAudience />
                <ComposerAttachments insertAsText={longTextPaste.insertAsText} />
              </InputGroupAddon>

              {line && botNotice}
              <div className={line ? 'flex min-w-0 items-end gap-1' : 'contents'}>
                {line && addMenu}
                {/* Scroll-wrapper owns max-h + overflow so overlay and textarea wrap/scroll together. */}
                <div
                  className={cn(
                    'relative grid max-h-48 min-w-0 overflow-y-auto @max-[400px]/composer:min-h-0',
                    line ? '-mb-1 flex-1 self-center pt-0.5' : !second && 'min-h-13 @min-[400px]/composer:-mx-1',
                  )}
                >
                  {voice}
                  <div className="col-start-1 row-start-1 min-w-0">
                    <ComposerField
                      bridge={chipField}
                      textareaRef={textareaRef}
                      placeholder={voice ? '' : placeholder}
                      onKeyDown={handleInputKeyDown}
                      onEnter={sendFromKeyboard}
                      onShiftTab={cyclePermission}
                    />
                  </div>
                </div>
                {!line && botNotice}
                <InputGroupAddon
                  align="block-end"
                  data-testid="chat-composer-toolbar"
                  focusControl={chipField?.focus}
                  className={cn(
                    'min-w-0 gap-0.5 p-0 text-sm text-inherit font-normal [&_button]:cursor-default @max-[321px]/composer:flex-wrap @max-[321px]/composer:gap-x-0 @max-[321px]/composer:gap-y-2',
                    second && SECOND_TOOLBAR,
                    !second && !line && '-ml-0.5 w-auto @min-[400px]/composer:-ml-1.5',
                    line && 'w-auto shrink-0 flex-nowrap',
                  )}
                >
                  {!line && addMenu}
                  <ComposerToolbar
                    ref={toolbarRef}
                    variant={variant}
                    bare={line}
                    context={<ComposerContext quiet={line} />}
                    actions={
                      <>
                        {second && variant !== 'side' && <BottomStrip inside />}
                        {variant !== 'side' && <ComposerVoiceButton />}
                        <SendControls
                          live={canSend && variant !== 'side' && <ComposerVoiceButton live />}
                          instead={variant !== 'side' && dictation}
                          submit={submit}
                          pending={pending}
                          needsProject={needsProject}
                          bridge={chipField}
                        />
                      </>
                    }
                  />
                </InputGroupAddon>
              </div>
            </InputGroup>
          </ComposerPrimitive.AttachmentDropzone>
        </ComposerPrimitive.Root>
      </ComposerTriggers>
    </>
  );
}
