import type { Page } from '@playwright/test';
import { windowedCount } from '../../fixtures/windowed-history.js';

const PAGED_COUNT = String(windowedCount(1));

type PaintKind = 'open' | 'page' | 'key';

interface PaintProbe {
  replays: Record<string, number>;
  measured?: Promise<number>;
  begin?: (event: Event) => void;
  ready: (kind: PaintKind, chatId: string, replays: number, edited: boolean) => boolean;
}

declare global {
  interface Window {
    historyPaintProbe: PaintProbe;
  }
}

export async function installHistoryPaintProbe(page: Page): Promise<void> {
  await page.addInitScript((count) => {
    window.historyPaintProbe = {
      replays: {},
      ready(kind, chatId, replays, edited) {
        if (kind === 'key') return edited;
        const column = document.querySelector('[data-kept-chat="open"]');
        if (kind === 'page')
          return (
            column?.querySelector('[data-testid="chat-message-list"]')?.getAttribute('data-loaded-count') === count &&
            column?.querySelector('[data-testid="chat-history-boundary"]')?.getAttribute('aria-busy') === 'false' &&
            Boolean(column?.querySelector('[data-testid="chat-message-list"] [data-message-id]'))
          );
        const tail = Array.from(column?.querySelectorAll('[data-testid="chat-user-message"]') ?? []).find((node) =>
          node.textContent?.includes('Needle turn 249'),
        );
        const rect = tail?.getBoundingClientRect();
        const viewport = column?.querySelector('[data-testid="chat-thread-viewport"]')?.getBoundingClientRect();
        return Boolean(
          (window.historyPaintProbe.replays[chatId] ?? 0) > replays &&
          !column?.querySelector('[data-testid="chat-thread-loading"]') &&
          tail &&
          getComputedStyle(tail).visibility === 'visible' &&
          rect &&
          viewport &&
          rect.bottom > Math.max(0, viewport.top) &&
          rect.top < Math.min(innerHeight, viewport.bottom),
        );
      },
    };
    for (const name of ['click', 'keydown', 'wheel'])
      window.addEventListener(name, (event) => window.historyPaintProbe.begin?.(event), true);
    const NativeSocket = window.WebSocket;
    window.WebSocket = class extends NativeSocket {
      constructor(url: string | URL, protocols?: string | string[]) {
        super(url, protocols);
        this.addEventListener('message', (event: MessageEvent<unknown>) => {
          if (typeof event.data !== 'string') return;
          const frame = JSON.parse(event.data) as {
            params?: { sessionId?: string; update?: { sessionUpdate?: string } };
          };
          const id = frame.params?.sessionId;
          if (frame.params?.update?.sessionUpdate === 'replay_complete' && id)
            window.historyPaintProbe.replays[id] = (window.historyPaintProbe.replays[id] ?? 0) + 1;
        });
      }
    };
  }, PAGED_COUNT);
}

export async function armHistoryPaint(page: Page, selector: string, kind: PaintKind): Promise<void> {
  await page.locator(selector).evaluate((element, kind) => {
    const probe = window.historyPaintProbe;
    const eventType = kind === 'open' ? 'click' : kind === 'page' ? 'wheel' : 'keydown';
    probe.measured = new Promise<number>((resolve, reject) => {
      const timeout = setTimeout(
        () => reject(new Error(`No painted ${kind} within 30 seconds`)),
        kind === 'open' ? 120_000 : 30_000,
      );
      probe.begin = (event) => {
        if (event.type !== eventType || !element.contains(event.target as Node)) return;
        probe.begin = undefined;
        const start = performance.now();
        const chatId = element.getAttribute('data-chat-id') ?? '';
        const replays = probe.replays[chatId] ?? 0;
        let edited = kind !== 'key';
        if (!edited)
          element.addEventListener(
            'input',
            () => {
              edited = true;
            },
            { once: true },
          );
        const tick = () => {
          if (!probe.ready(kind, chatId, replays, edited)) return void requestAnimationFrame(tick);
          requestAnimationFrame(() => {
            clearTimeout(timeout);
            resolve(performance.now() - start);
          });
        };
        requestAnimationFrame(tick);
      };
    });
  }, kind);
}

export async function historyPaintMs(page: Page): Promise<number> {
  return page.evaluate(() => {
    if (!window.historyPaintProbe.measured) throw new Error('Paint measurement was not armed');
    return window.historyPaintProbe.measured;
  });
}
