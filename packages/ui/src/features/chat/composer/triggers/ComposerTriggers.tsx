'use client';

/**
 * Wires our own trigger engine (`@/components/trigger-engine`) into the
 * composer:
 *   `/` — skills picker (sync, preloaded via SkillsProvider)
 *   `@` — desktop-parity mention picker (agents + sessions + project files fuzzy;
 *         `@dir/` project-tree + `@/`,`@~` filesystem drill-down) via an
 *         async-over-sync cache.
 *
 * The suggestion list itself is a portalled popover anchored to the composer
 * (`TriggerFieldPopover`), not a composer sibling — in flow it would grow the
 * thread's sticky viewport footer and push thread content up.
 *
 * `Unstable_TriggerPopoverRoot` is kept mounted with NO `<TP>` children —
 * purely so assistant-ui's `ComposerInputPluginProvider` exists (it's the
 * only public mounter of that registry). Our own field's
 * `{handleKeyDown, setCursorPosition}` is registered into that same registry,
 * so `ComposerPrimitive.Input` routes keys/cursor to it exactly as it would
 * to a native `<TP>`.
 */

import { useEffect, useMemo, type ReactNode, type RefObject } from 'react';
import { folderScope } from '@qlan-ro/mainframe-client-core/api/git-types';
import { ComposerPrimitive, INTERNAL, useAui, useAuiState } from '@assistant-ui/react';
import { useChatExtras } from '../../runtime/chat-extras';
import { useActiveThreadId } from '../../runtime/use-active-thread-id';
import { useChatSkills, useChatAgents } from '@/features/skills/use-chat-skills';
import { useDraftConfig } from '@/features/sessions/runtime/draft-config';
import { resolveDraftChatContext } from './resolve-draft-chat-context';
import { useSessionMentionSource } from '../sessions/use-session-mention-source';
import { createSessionInsertion } from '../sessions/session-trigger-wiring';
import { useOpenFiles } from './use-open-files';
import { getSessionFiles, searchFiles, getFileTree, browseFilesystem } from '@/lib/api/files';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { recentSlash } from './recent-slash';
import { buildSlashTriggerAdapter } from './slash-trigger-adapter';
import { appCommands, isAppCommand, runAppCommand } from './app-commands';
import { commandItemTestId } from './command-trigger-wiring';
import { mentionItemTestId, useMentionGlyph, useMentionItems } from './bot-mention-wiring';
import { createMentionCache } from './mention-adapter';
import { useMentionTriggerAdapter } from './use-mention-trigger-adapter';
import {
  literalDirectiveFormatter,
  mentionDirectiveFormatter,
  shouldCloseTriggerOnInsert,
} from './directive-formatter';
import { useTriggerField, type TriggerField } from '@/components/trigger-engine/use-trigger-field';
import { TriggerFieldPopover } from '@/components/trigger-engine/TriggerFieldPopover';
import type { TriggerConfig, TriggerItem } from '@/components/trigger-engine/types';
import { TriggerFieldAriaProvider } from './trigger-field-aria-context';
import { useComposerCard } from '../composer-card-context';
import { readLiveComposerState } from '../read-live-composer-state';
import { useMaskedText, type LexicalComposerBridge } from '../lexical/lexical-bridge';

const SLASH_COMMAND = literalDirectiveFormatter('/');
/** One of the app's own leaves nothing in the message. */
const SLASH_FORMATTER = {
  serialize: (item: TriggerItem) => (isAppCommand(item) ? '' : SLASH_COMMAND.serialize(item)),
};

/**
 * Builds the `/` skills and `@` mention trigger configs for the active chat,
 * plus the callback that re-asks the daemon which sessions are referenceable.
 */
function useComposerTriggerConfigs(lexical: LexicalComposerBridge | null): {
  triggers: TriggerConfig[];
  refreshSessions: () => void;
} {
  const extras = useChatExtras();
  const port = extras?.port ?? null;
  const activeChatId = extras?.state.chatId ?? null;
  const chatConfig = extras?.state.chatConfig ?? null;
  // Draft-aware: before the first send a __LOCALID_* thread has no daemon chat, so
  // fall back to the draft's project and folder so `@` file search works on a
  // fresh thread. See resolveDraftChatContext.
  const draft = useDraftConfig(activeChatId != null && chatConfig == null ? activeChatId : null);
  const { projectId, folder, adapterId, fileChatId: chatId } = resolveDraftChatContext(activeChatId, chatConfig, draft);

  const { slash } = useChatSkills();
  const agents = useChatAgents();
  const scope = JSON.stringify([getActiveDaemon().id, projectId, adapterId]);
  const recent = useMemo(() => recentSlash(scope), [scope]);
  const card = useComposerCard();
  const aui = useAui();
  const slashAdapter = useMemo(() => {
    // Only where the agent would read a command: at the start of the message.
    const own = (typed: string) =>
      readLiveComposerState(aui.composer).text.startsWith('/') ? appCommands(card, typed) : [];
    return buildSlashTriggerAdapter(slash.skills, slash.commands, recent.group, own);
  }, [slash, recent, card, aui]);

  const mentionCache = useMemo(
    () =>
      createMentionCache({
        sessionFiles:
          port && chatId && projectId
            ? async () => (await getSessionFiles(port, chatId)).filter((f) => f.status !== 'deleted').map((f) => f.path)
            : undefined,
        searchFiles: (q) =>
          port != null && projectId != null
            ? searchFiles(port, projectId, q, folderScope(chatId, folder))
            : Promise.resolve([]),
        getFileTree: (dir) =>
          port != null && projectId != null
            ? getFileTree(port, projectId, dir, folderScope(chatId, folder))
            : Promise.resolve([]),
        browseFilesystem: (dir) =>
          port != null ? browseFilesystem(port, dir, { includeFiles: true, includeHidden: true }) : Promise.resolve([]),
      }),
    [port, projectId, chatId, folder],
  );

  useEffect(() => mentionCache.request(''), [mentionCache]);
  const sessions = useSessionMentionSource({ port, projectId, activeChatId });
  const mentionItems = useMentionItems(sessions.items, lexical);
  const mentionGlyph = useMentionGlyph();
  const openFiles = useOpenFiles(projectId, chatId, folder);
  const mentionAdapter = useMentionTriggerAdapter(mentionCache, agents, mentionItems, openFiles);

  // The reference store and `useSubmitComposition` must key on the SAME id —
  // the aui thread item id, not the daemon chat id — or every reference line is
  // dropped at send.
  const threadId = useActiveThreadId() ?? null;
  const insertion = useMemo(
    () => createSessionInsertion({ threadId, pathByChatId: sessions.pathByChatId }),
    [threadId, sessions.pathByChatId],
  );

  const triggers = useMemo(
    () => [
      {
        char: '/',
        adapter: slashAdapter,
        formatter: SLASH_FORMATTER,
        itemTestIdPrefix: 'composer-skill-item',
        itemTestId: commandItemTestId,
        inlineDetails: true,
        closeOnInsert: (item: TriggerItem) => !isAppCommand(item),
        onInserted: (item: TriggerItem) => {
          // Later: the field takes the focus back first, which would close a menu.
          if (isAppCommand(item)) setTimeout(() => runAppCommand(card, item));
          else recent.remember(item);
        },
      },
      {
        char: '@',
        adapter: mentionAdapter,
        formatter: mentionDirectiveFormatter(insertion.resolveSessionLabel),
        itemTestIdPrefix: 'composer-file-item',
        itemTestId: mentionItemTestId,
        itemGlyph: mentionGlyph,
        inlineDetails: true,
        onInserted: insertion.onInserted,
        closeOnInsert: shouldCloseTriggerOnInsert,
      },
    ],
    [slashAdapter, mentionAdapter, mentionGlyph, insertion, recent, card],
  );

  return { triggers, refreshSessions: sessions.refresh };
}

/**
 * Registers the field's key/cursor handling into assistant-ui's composer-input
 * plugin registry — the same seam `ComposerPrimitive.Input` uses for a native
 * `<TP>`. `field.handleKeyDown`/`setCursorPosition` are referentially stable
 * (see `useTriggerField`), so this registers once and never churns.
 *
 * Must be rendered as a CHILD of `Unstable_TriggerPopoverRoot`, not inline in
 * the component that mounts it: a component's own hooks run before the JSX it
 * returns is committed, so calling this in that parent would look for the
 * registry context one level too high and always see `null`.
 */
function ComposerInputPluginBridge({ field }: { field: TriggerField }) {
  const aui = useAui();
  const registry = INTERNAL.useComposerInputPluginRegistryOptional();
  const { handleKeyDown, setCursorPosition } = field;
  useEffect(() => {
    if (!registry) {
      // An assistant-ui bump that renames this INTERNAL export takes `/` and `@`
      // out of the composer with no other symptom — say so rather than no-op.
      console.warn('[composer-triggers] assistant-ui composer-input plugin registry missing — / and @ are disabled');
      return;
    }
    return registry.register({
      handleKeyDown,
      setCursorPosition: (pos) => {
        if (hasTrigger(aui.composer.getState().text)) setCursorPosition(pos);
      },
    });
  }, [aui, registry, handleKeyDown, setCursorPosition]);
  return null;
}

function hasTrigger(text: string) {
  return text.includes('@') || text.includes('/');
}

export function ComposerTriggers({
  children,
  textareaRef,
  lexical = null,
}: {
  children: ReactNode;
  textareaRef?: RefObject<HTMLTextAreaElement | null>;
  /** The chip field's bridge, when it is on: picks become chips, and detection ignores chips. */
  lexical?: LexicalComposerBridge | null;
}) {
  const { triggers, refreshSessions } = useComposerTriggerConfigs(lexical);
  const aui = useAui();
  const text = useAuiState((s) => (hasTrigger(s.composer.text) ? s.composer.text : ''));
  const masked = useMaskedText(lexical);
  const field = useTriggerField({
    value: masked ?? text,
    onChange: (next) => aui.composer.setText(next),
    triggers,
    textareaRef,
    ...(lexical && { insert: lexical.insertPick }),
  });

  // Re-ask on open, not per keystroke: a session started since the last read
  // becomes offerable, and one whose transcript was deleted stops being.
  const triggerChar = field.trigger?.char;
  useEffect(() => {
    if (field.open && triggerChar === '@') refreshSessions();
  }, [field.open, triggerChar, refreshSessions]);

  return (
    <ComposerPrimitive.Unstable_TriggerPopoverRoot>
      <ComposerInputPluginBridge field={field} />
      {/* Outside TriggerFieldPopover's PopoverAnchor slot on purpose — that slot
          clones props onto its single child for Radix's anchor measurement, and
          a context provider isn't a forwardable DOM element. */}
      <TriggerFieldAriaProvider value={field.ariaProps}>
        <TriggerFieldPopover field={field} testId="composer-trigger-popover">
          {children}
        </TriggerFieldPopover>
      </TriggerFieldAriaProvider>
    </ComposerPrimitive.Unstable_TriggerPopoverRoot>
  );
}
