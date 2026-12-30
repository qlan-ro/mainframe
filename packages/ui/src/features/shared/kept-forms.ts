/**
 * Forms that can be reopened. A form closed with something unsaved stays
 * mounted, out of sight, for as long as its notice offers Reopen, so all that
 * was typed is still in it. `KeptFormsOutlet` mounts them in the app shell:
 * they outlive the page they were opened from.
 */
import { createContext, useContext, useLayoutEffect, useState, type ReactNode } from 'react';
import { create } from 'zustand';
import { showUnsaved } from './unsaved-notice';

export interface KeptForm {
  /** A form opened anew never takes over what an earlier one held. */
  turn: string;
  form: ReactNode;
  shown: boolean;
  onOpen: () => void;
  onClose: () => void;
  /** What parts of it that leave the screen had typed (`useKeptState`). */
  typed: Map<string, unknown>;
  /** What its notice would say if it closed now. Unset while nothing would be lost. */
  unsaved: { notice?: string };
  endNotice?: () => void;
}

export const useKeptForms = create<Record<string, KeptForm | undefined>>(() => ({}));
export const useKeptOutlet = create<{ mounted: boolean }>(() => ({ mounted: false }));

const get = (id: string) => useKeptForms.getState()[id];
const put = (id: string, form?: KeptForm) => useKeptForms.setState({ [id]: form });

type Opened = Pick<KeptForm, 'form' | 'onOpen' | 'onClose'>;

/** Shows the form as its opener now renders it. */
export function openForm(id: string, opened: Opened): void {
  const now = get(id);
  if (now?.shown) return put(id, { ...now, ...opened });
  now?.endNotice?.();
  put(id, { ...opened, turn: crypto.randomUUID(), shown: true, typed: new Map(), unsaved: {} });
}

/** Closes it, unless it waits for Reopen. */
export function closeForm(id: string): void {
  const now = get(id);
  if (now?.shown) put(id);
}

export function closeFromInside(id: string): void {
  const now = get(id);
  closeForm(id);
  now?.onClose();
}

function keepForm(id: string, notice: string): void {
  const now = get(id);
  if (!now) return;
  const reopen = () => {
    const kept = get(id);
    if (!kept) return;
    put(id, { ...kept, shown: true, endNotice: undefined });
    kept.onOpen();
  };
  put(id, { ...now, shown: false, endNotice: showUnsaved(notice, reopen, () => put(id)) });
}

/** Another item takes its place: what was typed in it waits for Reopen. */
export function replaceForm(id: string): void {
  const now = get(id);
  if (now?.shown && now.unsaved.notice) keepForm(id, now.unsaved.notice);
  else closeForm(id);
}

export function dropForms(): void {
  for (const form of Object.values(useKeptForms.getState())) form?.endNotice?.();
  useKeptForms.setState({}, true);
}

export const KeptFormId = createContext<string | null>(null);

/** Whether the form around it is on screen, and how it stays reachable once it closes. */
export function useKeptForm() {
  const id = useContext(KeptFormId);
  const shown = useKeptForms((s) => (id && s[id] ? s[id].shown : true));
  const tell = (notice?: string) => {
    const form = id ? get(id) : undefined;
    if (form) form.unsaved.notice = notice;
  };
  return { shown, tell, keep: (notice: string) => id !== null && keepForm(id, notice) };
}

/** State of a part that leaves the screen with its form and has to be there after Reopen. */
export function useKeptState<T>(name: string, initial: () => T) {
  const id = useContext(KeptFormId);
  const typed = id ? get(id)?.typed : undefined;
  const state = useState<T>(() => (typed?.has(name) ? (typed.get(name) as T) : initial()));
  const [value] = state;
  useLayoutEffect(() => void typed?.set(name, value), [typed, name, value]);
  return state;
}
