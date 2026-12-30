import { useSyncExternalStore } from 'react';

const AWAY_AFTER_MS = 5 * 60_000;
const SIGNS = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'focus'] as const;

/** Whether the window has the focus and the person did something in it in the last minutes. */
function isHere(): boolean {
  return document.hasFocus() && Date.now() - lastSign < AWAY_AFTER_MS;
}

let lastSign = Date.now();
let told = true;
const listeners = new Set<() => void>();

function update(): void {
  if (told === isHere()) return;
  told = !told;
  listeners.forEach((listener) => listener());
}

function sign(): void {
  lastSign = Date.now();
  update();
}

let timer: ReturnType<typeof setInterval> | undefined;

function subscribe(listener: () => void): () => void {
  if (listeners.size === 0) {
    for (const name of SIGNS) window.addEventListener(name, sign, { passive: true });
    window.addEventListener('blur', update);
    timer = setInterval(update, 30_000);
    told = isHere();
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size > 0) return;
    for (const name of SIGNS) window.removeEventListener(name, sign);
    window.removeEventListener('blur', update);
    clearInterval(timer);
  };
}

/** False while nobody looks at this window, however long a session stays open in it. */
export const usePersonHere = (): boolean => useSyncExternalStore(subscribe, isHere);
