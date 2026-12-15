import type { BootTailData, BootTailMessage } from '@/lib/daemon/boot-preflight';
import { renderMarkdownInto } from './render-markdown';

const NAV_RAIL_WIDTH = 55;
const DEFAULT_SIDEBAR_WIDTH = 240;
const DEFAULT_TRANSCRIPT_WIDTH = 760;

interface EarlyLayoutPrefs {
  sidebarVisible: boolean;
  sidebarWidth: number;
  transcriptWidth: number;
}

interface ActiveOverlay {
  root: HTMLElement;
  viewport: HTMLElement;
  chatId: string;
  userScrolledUp: boolean;
  distanceFromBottom: number;
}

let active: ActiveOverlay | null = null;

function readLayoutPrefs(): EarlyLayoutPrefs {
  const fallback: EarlyLayoutPrefs = {
    sidebarVisible: true,
    sidebarWidth: DEFAULT_SIDEBAR_WIDTH,
    transcriptWidth: DEFAULT_TRANSCRIPT_WIDTH,
  };
  try {
    const raw = localStorage.getItem('mf:ui-prefs');
    if (!raw) return fallback;
    const state = JSON.parse(raw)?.state;
    if (!state) return fallback;
    return {
      sidebarVisible: state.sidebarVisible !== false,
      sidebarWidth:
        typeof state.sidebarWidth === 'number' && Number.isFinite(state.sidebarWidth)
          ? Math.round(Math.min(480, Math.max(180, state.sidebarWidth)))
          : DEFAULT_SIDEBAR_WIDTH,
      transcriptWidth:
        typeof state.transcriptWidth === 'number' && Number.isFinite(state.transcriptWidth)
          ? Math.round(Math.min(1400, Math.max(480, state.transcriptWidth)))
          : DEFAULT_TRANSCRIPT_WIDTH,
    };
  } catch {
    return fallback;
  }
}

function buildUserRow(msg: BootTailMessage): HTMLElement {
  const row = document.createElement('div');
  row.dataset.messageId = msg.id;
  row.dataset.testid = 'chat-user-message';
  row.className = 'flex justify-end py-2';

  const bubble = document.createElement('div');
  bubble.className = 'mf-tr-bubble max-w-[85%]';
  const content = document.createElement('div');
  content.dataset.testid = 'chat-user-bubble';
  content.className = 'mf-prose rounded-[14px] border-0 bg-muted px-3.5 py-2 wrap-anywhere';
  for (const block of msg.blocks) {
    if (block.type === 'text' && block.text) renderMarkdownInto(content, block.text);
  }
  bubble.appendChild(content);
  row.appendChild(bubble);
  return row;
}

function buildAssistantRow(msg: BootTailMessage): HTMLElement {
  const row = document.createElement('div');
  row.dataset.messageId = msg.id;
  row.dataset.testid = 'chat-assistant-message';
  row.className = 'py-2';

  const tools = msg.blocks.filter((b) => b.type === 'tool');
  if (tools.length > 0) {
    const summary = document.createElement('div');
    summary.className = 'mb-1.5 text-xs text-muted-foreground';
    summary.textContent = tools.length === 1 ? tools[0]!.title || 'Used 1 tool' : `Used ${tools.length} tools`;
    row.appendChild(summary);
  }

  for (const block of msg.blocks) {
    if (block.type !== 'text' || !block.text) continue;
    const answer = document.createElement('div');
    answer.dataset.testid = 'chat-answer';
    answer.className = 'min-w-0 wrap-break-word mf-prose mf-tr-answer mt-1.5';
    renderMarkdownInto(answer, block.text);
    row.appendChild(answer);
  }
  return row;
}

export function mountEarlyBootTranscript(data: BootTailData): boolean {
  if (active || data.messages.length === 0) return false;
  const prefs = readLayoutPrefs();

  const overlay = document.createElement('div');
  overlay.dataset.earlyBootTranscript = '';
  overlay.dataset.mfChatId = data.chatId;
  overlay.className = 'fixed inset-0 z-[60] flex bg-sidebar text-foreground font-sans';

  const sidebarOffset = prefs.sidebarVisible ? NAV_RAIL_WIDTH + prefs.sidebarWidth : NAV_RAIL_WIDTH;
  const sidebarSpacer = document.createElement('div');
  sidebarSpacer.style.width = `${sidebarOffset}px`;
  sidebarSpacer.className = 'shrink-0 bg-sidebar';
  overlay.appendChild(sidebarSpacer);

  const card = document.createElement('div');
  card.className = 'relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background';
  card.style.setProperty('--mf-transcript-width', `${prefs.transcriptWidth}px`);

  const viewport = document.createElement('div');
  viewport.dataset.mfChatThread = '';
  viewport.dataset.mfChatId = data.chatId;
  viewport.dataset.scrollbar = 'none';
  viewport.className = 'relative flex min-h-0 flex-1 flex-col overflow-y-auto';

  const column = document.createElement('div');
  column.className =
    'relative mx-auto w-[calc(100%-0.5rem)] max-w-(--mf-transcript-width) flex-1 px-5 pt-(--mf-edge-fade-size) pb-(--mf-edge-fade-size)';

  const list = document.createElement('div');
  list.setAttribute('role', 'log');
  list.setAttribute('aria-label', data.title ? `Conversation: ${data.title}` : 'Conversation');
  list.dataset.testid = 'chat-message-list';
  list.dataset.earlyBootList = '';

  for (const msg of data.messages) {
    list.appendChild(msg.role === 'user' ? buildUserRow(msg) : buildAssistantRow(msg));
  }

  column.appendChild(list);
  viewport.appendChild(column);
  card.appendChild(viewport);

  // Reserve the composer footer height so the visible tail stays vertically aligned on swap.
  const footerReserve = document.createElement('div');
  footerReserve.className = 'h-[88px] shrink-0 bg-background';
  card.appendChild(footerReserve);

  overlay.appendChild(card);
  document.body.appendChild(overlay);

  // Pin to the tail before the first frame paints.
  viewport.scrollTop = viewport.scrollHeight;

  const entry: ActiveOverlay = {
    root: overlay,
    viewport,
    chatId: data.chatId,
    userScrolledUp: false,
    distanceFromBottom: 0,
  };
  viewport.addEventListener(
    'scroll',
    () => {
      const dist = viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop;
      entry.distanceFromBottom = Math.max(0, dist);
      entry.userScrolledUp = dist > 8;
    },
    { passive: true },
  );
  active = entry;
  return true;
}

export function dismissEarlyBootTranscript(realViewport?: HTMLElement | null): void {
  const entry = active;
  if (!entry) return;
  active = null;
  if (entry.userScrolledUp && realViewport && realViewport.getAttribute('data-mf-chat-id') === entry.chatId) {
    const targetTop = Math.max(0, realViewport.scrollHeight - realViewport.clientHeight - entry.distanceFromBottom);
    realViewport.scrollTop = targetTop;
  }
  entry.root.remove();
}
