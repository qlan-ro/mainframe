/**
 * mfToast — the app's one toast API, on Sonner (components/ui/sonner).
 *
 * Every raise goes through here rather than sonner directly, so type→duration
 * policy and the details affordance stay in one place. Errors and permission
 * asks persist (Infinity + sonner's close button); the rest auto-dismiss.
 * Buttons use sonner's own slots: the primary action in `action`, Details in
 * `cancel`, so Sonner handles them.
 *
 * `details` is the escape hatch for abstract failures ("Agent Error"): pass
 * the raw payload (stack, stderr, response body) and the toast grows a
 * Details button that opens the ToastDetailsHost dialog — the toast itself
 * clamps to three lines.
 *
 * `mfToast.request` raises a persistent toast the caller owns by id: it stays
 * until the caller dismisses it (`mfToast.dismiss`), carries its own buttons in
 * the description slot, and cannot be swiped away (background requests).
 *
 * Usage:
 *   mfToast.success('Branch pushed')
 *   mfToast.error('Push failed', { description: err.message, details: String(err.stack) })
 *   mfToast({ type: 'info', title: 'Running…', chatId: 'chat-123' })
 */
import * as React from 'react';
import { toastFailure } from './toast-failure';
import { toast } from 'sonner';
import { ClampedDescription } from '@/components/ui/toast-parts';
import { openSessionById } from '@/lib/session-nav';
import { showToastDetails } from '@/store/toast-details';

const AUTO_DISMISS_MS = 4200;

export type ToastType = 'success' | 'error' | 'warning' | 'info' | 'permission';

export interface MfToastAction {
  label: string;
  onClick: () => void;
  /** Leave the toast up after the click: the handler replaces or dismisses it by id. */
  keepOpen?: boolean;
}

export interface MfToastOptions {
  id?: string;
  description?: string;
  chatId?: string;
  /** Generic action button. Takes precedence over the chatId CTA. */
  action?: MfToastAction;
  /** Raw payload behind a Details button (stack, stderr, response body …). */
  details?: string;
  /** Milliseconds, for a toast whose action needs longer than the default. */
  duration?: number;
}

export interface MfToastInput extends MfToastOptions {
  type: ToastType;
  title: string;
}

let nextId = 0;

// Sonner removes the toast after an action click unless the click is default-prevented.
const keptOpen = ({ label, onClick }: MfToastAction) => ({
  label,
  onClick: (event: React.MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    onClick();
  },
});

function fire(input: MfToastInput, id: string = input.id ?? `mf-toast-${++nextId}`) {
  const { type, chatId, action, duration = AUTO_DISMISS_MS } = input;
  const failure = type === 'error' ? toastFailure(input.title, input.description) : undefined;
  const { title, description } = failure ?? input;
  const details = input.details ?? failure?.details;
  const persistent = type === 'error' || type === 'permission';
  const primary =
    action ?? (chatId != null ? { label: 'Open session', onClick: () => openSessionById(chatId) } : undefined);
  const button = primary?.keepOpen ? keptOpen(primary) : primary;

  // When the description overflows its 3-line clamp and the caller gave no
  // details, re-issue by id with the full text behind a Details button.
  // Sonner re-measures height only when a slot changes, hence the re-issue.
  const onOverflow =
    description != null && details == null ? () => fire({ ...input, details: description }, id) : undefined;

  // Permission has no native sonner method; it renders as a warning toast.
  const method = type === 'permission' ? toast.warning : toast[type];
  method(title, {
    id,
    description:
      description != null ? React.createElement(ClampedDescription, { text: description, onOverflow }) : undefined,
    duration: persistent ? Infinity : duration,
    closeButton: persistent,
    action: button,
    cancel:
      details != null
        ? { label: 'Details', onClick: () => showToastDetails({ title, description, details }) }
        : undefined,
  });
}

export interface MfRequestToast {
  id: string;
  /** Gate requests warn; offers inform. */
  tone: 'warning' | 'info';
  title: React.ReactNode;
  body: React.ReactNode;
}

/** A persistent toast the caller keeps by id and dismisses itself. Re-raising an id updates it in place. */
function request({ id, tone, title, body }: MfRequestToast) {
  toast[tone](title, { id, description: body, duration: Infinity, dismissible: false, closeButton: false });
}

function dismiss(id: string) {
  toast.dismiss(id);
}

function dismissIfActive(id: string) {
  // Sonner retains dismissed IDs even for toasts that never existed.
  if (toast.getToasts().some((item) => item.id === id)) toast.dismiss(id);
}

function success(title: string, opts?: MfToastOptions) {
  fire({ type: 'success', title, ...opts });
}

function error(title: string, opts?: MfToastOptions) {
  fire({ type: 'error', title, ...opts });
}

function warning(title: string, opts?: MfToastOptions) {
  fire({ type: 'warning', title, ...opts });
}

function info(title: string, opts?: MfToastOptions) {
  fire({ type: 'info', title, ...opts });
}

function permission(title: string, opts?: MfToastOptions) {
  fire({ type: 'permission', title, ...opts });
}

export const mfToast = Object.assign(fire, {
  success,
  error,
  warning,
  info,
  permission,
  request,
  dismiss,
  dismissIfActive,
});
