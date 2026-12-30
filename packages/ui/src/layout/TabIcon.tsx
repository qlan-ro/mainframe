import {
  Bot,
  Diff,
  Eye,
  FileCode,
  FileText,
  Globe,
  Image,
  Lock,
  Split,
  SquareTerminal,
  Table,
  Terminal,
  type LucideIcon,
} from 'lucide-react';
import { ChatIcon, ChatsIcon } from '@/components/ui/glyphs';
import { inferLanguage } from '@/lib/editor/file-types';
import { pickViewerKind, type ViewerKind } from '@/features/viewers/viewer-kind';
import { ConversationTabDot } from '@/features/workspace-chat/conversation-tab-state';
import { isHtmlFile } from '@/lib/files/file-ref';
import { cn } from '@/lib/utils';
import type { ChatTabRole, RunTab } from '@/store/run-pane';
import { UnsavedDot } from './UnsavedDot';

type Glyph = { glyph: LucideIcon | typeof ChatIcon; className?: string };

const GLYPHS: Record<Exclude<RunTab['kind'], 'chat' | 'code' | 'viewer'>, Glyph['glyph']> = {
  preview: Eye,
  url: Globe,
  artifact: FileText,
  html: Globe,
  console: SquareTerminal,
  terminal: Terminal,
  skill: FileText,
  diff: Diff,
  agent: Bot,
};

const FILE_GLYPHS: Record<ViewerKind, LucideIcon> = {
  image: Image,
  svg: Image,
  csv: Table,
  pdf: FileText,
  code: FileCode,
};

/** A delegated task is the sub-agent's robot, filled (T1c). */
const CHAT_GLYPHS: Record<ChatTabRole, Glyph> = {
  fork: { glyph: Split, className: 'rotate-90' },
  side: { glyph: ChatsIcon },
  task: { glyph: Bot, className: 'fill-current/25' },
  session: { glyph: ChatIcon },
};

function tabGlyph(tab: RunTab): Glyph {
  if (tab.kind === 'chat') return CHAT_GLYPHS[tab.role ?? 'session'];
  if (tab.kind !== 'code' && tab.kind !== 'viewer') return { glyph: GLYPHS[tab.kind] };
  const path = tab.path ?? '';
  if (isHtmlFile(path)) return { glyph: Globe };
  return { glyph: inferLanguage(path) === 'markdown' ? FileText : FILE_GLYPHS[pickViewerKind(path)] };
}

/** What kind of tab it is, with a dot for a file that is not saved or a chat that works or waits. */
export function TabIcon({ tab, active, locked }: { tab: RunTab; active: boolean; locked: boolean }) {
  const { glyph, className } = tabGlyph(tab);
  const Icon = locked ? Lock : glyph;
  return (
    <span className="relative inline-flex shrink-0">
      <Icon className={cn('size-3.5', active ? 'text-foreground' : 'text-muted-foreground', className)} />
      {tab.kind === 'chat' && <ConversationTabDot tab={tab} />}
      {(tab.kind === 'code' || tab.kind === 'html' || tab.kind === 'skill') && tab.path && <UnsavedDot tab={tab} />}
    </span>
  );
}
