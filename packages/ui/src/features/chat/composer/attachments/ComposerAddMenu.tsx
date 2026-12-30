'use client';

/** The composer's `+` (C4): attach files, mention a file or agent, or pick a command or skill. */
import { useRef, useState, type RefObject } from 'react';
import { AtSignIcon, CornerDownRightIcon, FileTextIcon, PlusIcon, WrenchIcon } from 'lucide-react';
import { ChatsIcon, PaperclipIcon } from '@/components/ui/glyphs';
import { ComposerPrimitive, useAui } from '@assistant-ui/react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { InputGroupButton } from '@/components/ui/input-group';
import { chordHint } from '@/features/shortcuts/chord-hint';
import { useKeybindingsStore } from '@/features/shortcuts/keybindings-store';
import { asideIn } from '../../outbox/aside';
import { useShownRecords } from '../../outbox/use-bring-back';
import { focusVisibleComposer } from '../focus-composer';
import { isMacPlatform } from '@/features/shortcuts/platform';
import { ASK_SIDE, askSideKeys } from '../send/delivery-hint';
import { useCanAskSide } from '../send/use-can-ask-side';
import { useHasDraft } from '../send/use-submit-composition';
import { ComposerHint } from '../composer-card-context';
import { toolbarButton } from '../config-toolbar/toolbar-button';
import { readLiveComposerState } from '../read-live-composer-state';
import { mentionDraft, writeComposerDraft } from '../triggers/open-mention-trigger';
import { useFileReferencePicker } from '../../file-reference/use-file-reference-picker';

/**
 * Opens the same mention popover typing "@" does. The "@" is written into the
 * textarea through its real change path, not through `composer.setText`: a
 * programmatic write fires no DOM event, so the trigger engine's tracked
 * cursor never moves and detection finds nothing.
 */
function useOpenMention(textareaRef: RefObject<HTMLTextAreaElement | null>): (marker?: string) => void {
  const aui = useAui();
  return (marker) => {
    const next = mentionDraft(readLiveComposerState(aui.composer).text, marker);
    const el = textareaRef.current;
    if (el) writeComposerDraft(el, next);
    else aui.composer.setText(next);
  };
}

/** Only with something to set aside, and only one at a time. */
function SetAsideItem({ onSelect }: { onSelect: () => void }) {
  const hasDraft = useHasDraft();
  const aside = asideIn(useShownRecords());
  const chord = useKeybindingsStore(() => chordHint('chat.set-aside'));
  if (!hasDraft || aside) return null;
  return (
    <DropdownMenuItem data-testid="composer-add-aside" onSelect={onSelect}>
      <CornerDownRightIcon />
      Set aside, answer first
      {chord && <DropdownMenuShortcut>{chord}</DropdownMenuShortcut>}
    </DropdownMenuItem>
  );
}

function AskSideItem({ onSelect }: { onSelect: () => void }) {
  const canAsk = useCanAskSide();
  if (!useHasDraft() || !canAsk) return null;
  return (
    <DropdownMenuItem data-testid="composer-add-ask-side" onSelect={onSelect}>
      <ChatsIcon />
      {ASK_SIDE}
      <DropdownMenuShortcut>{askSideKeys(isMacPlatform())}</DropdownMenuShortcut>
    </DropdownMenuItem>
  );
}

export function ComposerAddMenu({
  textareaRef,
  onOpenMention,
  onSetAside,
  onAskSide,
}: {
  onSetAside?: () => void;
  onAskSide?: () => void;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  /** The chip field opens the menu through its editor instead (`lexical-bridge.ts`). */
  onOpenMention?: (marker?: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const openTextareaMention = useOpenMention(textareaRef);
  const openMention = onOpenMention ?? openTextareaMention;
  // The menu returns focus to its trigger as it closes; a pick that needs the
  // field, or the file dialog, runs after that.
  const afterClose = useRef<(() => void) | null>(null);
  const addFiles = useRef<HTMLButtonElement>(null);
  const reference = useFileReferencePicker();

  return (
    <>
      {/* aui's own add-attachment owns the file dialog; the menu item clicks it. */}
      <ComposerPrimitive.AddAttachment asChild>
        <button ref={addFiles} type="button" tabIndex={-1} aria-hidden className="hidden" />
      </ComposerPrimitive.AddAttachment>
      {reference.input}
      <DropdownMenu open={open} onOpenChange={setOpen}>
        <ComposerHint label="Attach or mention">
          <DropdownMenuTrigger asChild>
            <InputGroupButton
              size="sm"
              data-testid="composer-add-menu"
              aria-label="Attach or mention"
              className={toolbarButton(
                open,
                'w-7 shrink-0 justify-center rounded-full p-0 hover:text-ink-secondary aria-expanded:bg-chrome-press',
              )}
            >
              <PlusIcon className="size-4" />
            </InputGroupButton>
          </DropdownMenuTrigger>
        </ComposerHint>
        <DropdownMenuContent
          align="start"
          side="top"
          sideOffset={6}
          className="w-65"
          onCloseAutoFocus={(e) => {
            const run = afterClose.current;
            if (!run) return;
            afterClose.current = null;
            e.preventDefault();
            run();
          }}
        >
          <DropdownMenuItem
            data-testid="composer-add-attachment"
            onSelect={() => {
              afterClose.current = () => addFiles.current?.click();
            }}
          >
            <PaperclipIcon />
            Attach files…
          </DropdownMenuItem>
          {reference.eligible && (
            <DropdownMenuItem
              data-testid="composer-reference-file"
              onSelect={() => {
                afterClose.current = reference.open;
              }}
            >
              <FileTextIcon />
              Reference a Mac file…
            </DropdownMenuItem>
          )}
          <DropdownMenuItem
            data-testid="composer-add-mention"
            onSelect={() => {
              afterClose.current = openMention;
            }}
          >
            <AtSignIcon />
            Mention a file or agent…
            <DropdownMenuShortcut>@</DropdownMenuShortcut>
          </DropdownMenuItem>
          <DropdownMenuItem
            data-testid="composer-add-command"
            onSelect={() => {
              afterClose.current = () => openMention('/');
            }}
          >
            <WrenchIcon />
            Run a command or skill…
            <DropdownMenuShortcut>/</DropdownMenuShortcut>
          </DropdownMenuItem>
          {onAskSide && (
            <AskSideItem
              onSelect={() => {
                afterClose.current = () => {
                  onAskSide();
                  focusVisibleComposer();
                };
              }}
            />
          )}
          {onSetAside && (
            <SetAsideItem
              onSelect={() => {
                afterClose.current = () => {
                  onSetAside();
                  focusVisibleComposer();
                };
              }}
            />
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}
