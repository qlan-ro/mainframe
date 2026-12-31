import { useRef, useState } from 'react';
import { ArchiveIcon, Brain, ChevronDown, ChevronRight, Cpu, Search, Settings, Shield } from 'lucide-react';
import { NO_PROJECT } from '@qlan-ro/mainframe-client-core/api/project-bots';
import type { ProjectBot } from '@qlan-ro/mainframe-types';
import { BotFace } from '@/components/ui/bot-face';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { FadeLabel } from '@/components/ui/fade-label';
import { Popover, PopoverAnchor } from '@/components/ui/popover';
import { activeModel } from '@/features/chat/composer/config-toolbar/active-model';
import { ConfigDialogs } from '@/features/chat/composer/config-toolbar/ConfigDialogs';
import { ModelPicker } from '@/features/chat/composer/config-toolbar/model-picker/ModelPicker';
import { PermissionSection } from '@/features/chat/composer/config-toolbar/model-picker/PermissionSection';
import { PickerPopover } from '@/features/chat/composer/config-toolbar/model-picker/PickerPopover';
import type { ModelMenuProps } from '@/features/chat/composer/config-toolbar/model-picker/picker-props';
import { permissionDisplay, permissionStatus } from '@/features/chat/composer/config-toolbar/PermissionSelect';
import { useConfigMenu } from '@/features/chat/composer/config-toolbar/use-config-menu';
import { useFindInChatStore } from '@/features/chat/find/find-in-chat-store';
import { findSession, useSessionItems } from '@/features/chat/orchestration/use-session-items';
import { useArchiveSession } from '@/features/sessions/sidebar/use-archive-session';
import type { SessionItem } from '@/features/sessions/view-model/chat-to-thread-custom';
import { useNotesOwner } from '../../cloud/account';
import { MemoryDialog } from '../../my-work/MemoryDialog';
import { KeptForm } from '../../shared/KeptForm';
import { useProjectSettings } from '../project-settings-store';

type Panel = 'model' | 'permissions';

function Value({ children }: { children: string }) {
  return (
    <span className="ml-auto flex min-w-0 items-center gap-1 pl-4 text-muted-foreground">
      <FadeLabel>{children}</FadeLabel>
      <ChevronRight aria-hidden className="size-3.5" />
    </span>
  );
}

function ConfigItems({
  menu,
  locked,
  show,
}: {
  menu: ModelMenuProps;
  locked: boolean;
  show: (panel: Panel) => unknown;
}) {
  const { modelLabel, effortLabel } = activeModel(menu);
  const { mode, planning } = permissionDisplay(menu.chat);
  return (
    <>
      <DropdownMenuItem data-testid="bot-menu-model" disabled={locked} onSelect={() => show('model')}>
        <Cpu />
        Model
        <Value>{[modelLabel, effortLabel].filter(Boolean).join(' ')}</Value>
      </DropdownMenuItem>
      <DropdownMenuItem data-testid="bot-menu-permissions" onSelect={() => show('permissions')}>
        <Shield />
        Permissions
        <Value>{permissionStatus(mode, planning)}</Value>
      </DropdownMenuItem>
      <DropdownMenuSeparator />
    </>
  );
}

function ArchiveItem({ item }: { item: SessionItem }) {
  return (
    <>
      <DropdownMenuSeparator />
      <DropdownMenuItem data-testid="bot-menu-archive" onSelect={useArchiveSession(item)}>
        <ArchiveIcon />
        Archive
      </DropdownMenuItem>
    </>
  );
}

/** The bot starts a fresh chat once this one is archived. A coordinator's is the page itself. */
function ArchiveChat({ chatId }: { chatId: string }) {
  const item = findSession(useSessionItems(), chatId);
  return item?.status === 'regular' ? <ArchiveItem item={item} /> : null;
}

/** A bot's name in the header, and behind it what belongs to its chat. */
export function BotMenu({ bot, projectId }: { bot: ProjectBot; projectId?: string }) {
  const settingsIn = projectId ?? (bot.coordinator ? undefined : NO_PROJECT);
  const accountId = useNotesOwner();
  const showBot = useProjectSettings((s) => s.showBot);
  const find = useFindInChatStore((s) => s.open);
  const [memory, setMemory] = useState(false);
  const [panel, setPanel] = useState<Panel | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const chosen = useRef<Panel | null>(null);
  // Only once the menu gave the focus up: focus going back to the name would close the panel at once.
  function showChosen(event: Event) {
    if (!chosen.current) return;
    event.preventDefault();
    setPanel(chosen.current);
    chosen.current = null;
  }
  const { menu, tuning, unattended } = useConfigMenu('main');
  function showFind() {
    useProjectSettings.getState().close();
    find();
  }
  return (
    <Popover open={panel !== null} onOpenChange={(open) => !open && setPanel(null)}>
      <DropdownMenu>
        <PopoverAnchor asChild>
          <DropdownMenuTrigger asChild>
            <Button
              ref={trigger}
              variant="ghost"
              data-testid="chat-header-bot"
              aria-label={bot.name}
              className="h-7 min-w-0 shrink gap-1.5 px-1.5 text-body font-medium hover:bg-sidebar-accent"
            >
              <BotFace face={bot.face} size={24} />
              <FadeLabel className="max-w-40">{bot.name}</FadeLabel>
              <ChevronDown aria-hidden className="text-muted-foreground" />
            </Button>
          </DropdownMenuTrigger>
        </PopoverAnchor>
        <DropdownMenuContent align="start" className="w-68" onCloseAutoFocus={showChosen}>
          {menu && <ConfigItems menu={menu} locked={tuning.disabled} show={(panel) => (chosen.current = panel)} />}
          <DropdownMenuItem
            data-testid="bot-menu-memory"
            onSelect={() => (settingsIn ? showBot(settingsIn, `own:${bot.id}`) : setMemory(true))}
          >
            {bot.coordinator ? <Brain /> : <Settings />}
            {settingsIn ? (bot.coordinator ? 'Memory and instructions' : 'Settings') : 'Memory'}
          </DropdownMenuItem>
          <DropdownMenuItem data-testid="bot-menu-find" onSelect={showFind}>
            <Search />
            Find in chat
          </DropdownMenuItem>
          {!bot.coordinator && bot.chatId && <ArchiveChat chatId={bot.chatId} />}
        </DropdownMenuContent>
      </DropdownMenu>
      <PickerPopover
        side="bottom"
        align="start"
        aria-label={panel === 'permissions' ? 'Permissions' : 'Model and effort'}
        data-testid={`bot-menu-${panel ?? 'closed'}-panel`}
        className={panel === 'permissions' ? 'w-80' : undefined}
      >
        {menu && panel === 'model' && <ModelPicker {...menu} onClose={() => setPanel(null)} />}
        {menu && panel === 'permissions' && <PermissionSection control={menu.permissions} />}
      </PickerPopover>
      {menu && (
        <ConfigDialogs
          menu={menu}
          tuning={tuning}
          unattended={unattended}
          anchor={() => trigger.current ?? undefined}
        />
      )}
      <KeptForm open={memory} onOpen={() => setMemory(true)} onClose={() => setMemory(false)}>
        {(close) => <MemoryDialog key={JSON.stringify(accountId)} accountId={accountId} close={close} />}
      </KeptForm>
    </Popover>
  );
}
