/** A footnote marker, or a note's way back: jumps inside its own reply, since every reply numbers from 1. */
import {
  cloneElement,
  useLayoutEffect,
  useState,
  type AnchorHTMLAttributes,
  type MouseEvent,
  type ReactElement,
  type RefAttributes,
} from 'react';
import { LinkPreview } from './LinkPreview';

function findNote(anchor: HTMLElement, href: string | undefined) {
  if (!href) return;
  let id: string;
  try {
    id = decodeURIComponent(href.slice(1));
  } catch {
    return;
  }
  return anchor.closest('.aui-md')?.querySelector<HTMLElement>(`[id="${CSS.escape(id)}"]`);
}

function noteText(anchor: HTMLElement, href: string | undefined) {
  const note = findNote(anchor, href)?.cloneNode(true) as HTMLElement | undefined;
  note?.querySelectorAll('[data-footnote-backref]').forEach((back) => back.remove());
  return note?.textContent?.trim() || 'Footnote unavailable';
}

export function FootnoteLink({ href, children, ...props }: AnchorHTMLAttributes<HTMLAnchorElement>): ReactElement {
  const jump = (event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    const note = findNote(event.currentTarget, href);
    if (!note) return;
    if (!note.matches('a, button, [tabindex]')) note.tabIndex = -1;
    note.scrollIntoView({ block: 'nearest' });
    note.focus({ preventScroll: true });
  };
  const anchor = (
    <a
      {...props}
      href={href}
      data-testid="chat-footnote-link"
      data-chat-link
      onClick={jump}
      className="mf-link rounded-sm no-underline! focus-visible:focus-line"
    >
      {children}
    </a>
  );
  if (!('data-footnote-ref' in props)) return anchor;
  const label = typeof children === 'string' || typeof children === 'number' ? `Footnote ${children}` : 'Footnote';
  return <FootnotePreview label={label} href={href} anchor={anchor} />;
}

function FootnotePreview({
  label,
  href,
  anchor,
}: {
  label: string;
  href?: string;
  anchor: ReactElement<RefAttributes<HTMLAnchorElement>>;
}) {
  const [trigger, setTrigger] = useState<HTMLAnchorElement | null>(null);
  const [text, setText] = useState('Footnote unavailable');

  useLayoutEffect(() => {
    const reply = trigger?.closest('.aui-md');
    if (!trigger || !reply) return;
    const update = () => setText(noteText(trigger, href));
    update();
    const observer = new MutationObserver(update);
    observer.observe(reply, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['id'],
    });
    return () => observer.disconnect();
  }, [trigger, href]);

  return (
    <LinkPreview label={label} preview={text}>
      {cloneElement(anchor, { ref: setTrigger })}
    </LinkPreview>
  );
}
