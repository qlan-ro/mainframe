import * as React from 'react';
import { focusAround, focusPath, tabOf, type FocusPath } from './focus-place';

interface FocusReturn {
  /** The control that opened the dialog, then what was around it, for when it is gone by the time the dialog closes. */
  opener: FocusPath;
  /** The menu row that opened it, which is still there when the menu stayed open around the dialog. */
  row: Element | null;
  /** A mounted trigger gets the focus back from Radix. */
  hasTrigger: () => boolean;
  /** Returns its own undo. */
  addTrigger: () => () => void;
}

const FocusReturnContext = React.createContext<FocusReturn | null>(null);
const DIALOG = '[role=dialog], [role=alertdialog]';

function* targets([control, ...around]: FocusPath) {
  if (control?.isConnected) yield control;
  for (const element of around) {
    const tab = tabOf(element);
    if (tab) yield tab;
    if (element.isConnected && element.matches(DIALOG)) yield element;
  }
}

function returnFocus(opener: FocusPath): boolean {
  for (const target of targets(opener)) {
    if (target instanceof HTMLElement) target.focus();
    if (document.activeElement === target) return true;
  }
  return focusAround(opener.slice(1)) !== undefined;
}

/** Whether something outside the closed dialog took the focus, such as the chat its action opened. */
function focusMoved(closed: EventTarget | null) {
  const active = document.activeElement;
  if (!active || active === document.body || active.matches(DIALOG)) return false;
  return !(closed instanceof Node && closed.contains(active));
}

function createTriggers() {
  let count = 0;
  return {
    hasTrigger: () => count > 0,
    addTrigger: () => {
      count++;
      return () => {
        count--;
      };
    },
  };
}

/** Around a dialog's root. Reads the opener in the render that opens it, before a menu it came from unmounts. */
export function FocusReturnScope({ open = false, children }: { open?: boolean; children: React.ReactNode }) {
  const [wasOpen, setWasOpen] = React.useState(false);
  const [opener, setOpener] = React.useState<FocusPath>([]);
  const [row, setRow] = React.useState<Element | null>(null);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setOpener(focusPath(document.activeElement));
      setRow(document.activeElement?.closest('[role=menu] *') ?? null);
    }
  }
  const [{ hasTrigger, addTrigger }] = React.useState(createTriggers);
  const value = React.useMemo(() => ({ opener, row, hasTrigger, addTrigger }), [opener, row, hasTrigger, addTrigger]);
  return <FocusReturnContext value={value}>{children}</FocusReturnContext>;
}

/** Marks the dialog as having a trigger while the calling component is mounted. */
export function useFocusTrigger() {
  const addTrigger = React.use(FocusReturnContext)?.addTrigger;
  React.useEffect(() => addTrigger?.(), [addTrigger]);
}

/** `onCloseAutoFocus` for a dialog's content. The caller's own handler goes first and can prevent the default. */
export function useFocusReturn(own?: (event: Event) => void) {
  const scope = React.use(FocusReturnContext);
  return (event: Event) => {
    own?.(event);
    if (event.defaultPrevented || !scope || scope.hasTrigger() || focusMoved(event.target)) return;
    if (returnFocus(scope.row?.isConnected ? [scope.row] : scope.opener)) event.preventDefault();
  };
}

/** A browser moves the focus to the page when the control in use is disabled, as a button is during its work. */
function holdFocus(content: HTMLElement): () => void {
  let used: Element | null = null;
  const remember = (target: EventTarget | null) => {
    if (target !== content) used = target instanceof HTMLElement ? target : null;
  };
  const onFocus = ({ target }: FocusEvent) => remember(target);
  if (content.contains(document.activeElement)) remember(document.activeElement);
  const observer = new MutationObserver((changes) => {
    for (const { target } of changes) {
      if (!(target instanceof HTMLElement) || target !== used) continue;
      const active = document.activeElement;
      const off = target.matches(':disabled');
      if (off && (active === target || active === document.body)) content.focus();
      if (!off && active === content) target.focus();
    }
  });
  content.addEventListener('focusin', onFocus);
  observer.observe(content, { attributeFilter: ['disabled'], subtree: true });
  return () => {
    content.removeEventListener('focusin', onFocus);
    observer.disconnect();
  };
}

/** Radix's focus trap starts after React's `autoFocus`, so it has no control to go back to until it hears of one. */
function announceFocus(content: HTMLElement) {
  const active = document.activeElement;
  if (active && active !== content && content.contains(active)) {
    active.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
  }
}

/** A dialog content's `ref`. Keeps the focus in the dialog, also while its control is off, and gives it back after. */
export function useHeldFocus(own?: React.Ref<HTMLDivElement | null>): React.RefCallback<HTMLDivElement> {
  const [content, setContent] = React.useState<HTMLDivElement | null>(null);
  React.useImperativeHandle<HTMLDivElement | null, HTMLDivElement | null>(own, () => content, [content]);
  React.useEffect(() => {
    if (!content) return;
    announceFocus(content);
    return holdFocus(content);
  }, [content]);
  return setContent;
}
