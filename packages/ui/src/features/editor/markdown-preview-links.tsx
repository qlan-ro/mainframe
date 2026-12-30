/** Links and images of the Markdown preview. A file target is relative to the previewed file, as on GitHub. */
import { createContext, useContext, type ComponentPropsWithoutRef, type MouseEvent } from 'react';
import type { ExtraProps } from 'react-markdown';
import { FileRefLink } from '@/features/chat/parts/FileRefLink';
import { MarkdownImage } from '@/features/chat/parts/MarkdownImage';
import { useViewerAbsolutePath } from '@/features/viewers/viewer-file-path';
import { resolveFileHref, safeDecode } from '@/lib/files/file-href';
import { fileUriToPath } from '@/lib/files/file-uri';
import { useHost } from '@/lib/host';

const LINK_CLASS = 'text-accent-ink underline underline-offset-2';
const HEADINGS = 'h1, h2, h3, h4, h5, h6';

/** Path of the file being previewed. */
export const PreviewFileContext = createContext('');

/** GitHub's anchor name for a heading. */
function headingSlug(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, '')
    .replace(/ /g, '-');
}

/** The heading an anchor names, or the element with that id: a footnote or its marker. */
function findAnchor(link: HTMLElement, href: string): Element | undefined {
  const id = href.slice(1);
  const slug = safeDecode(id).toLowerCase();
  const seen = new Map<string, number>();
  const targets = link.closest('.mf-editor-selectable')?.querySelectorAll(`[id], ${HEADINGS}`) ?? [];
  return [...targets].find((target) => {
    if (target.id === id) return true;
    if (!target.matches(HEADINGS)) return false;
    const name = headingSlug(target.textContent ?? '');
    const repeat = seen.get(name) ?? 0;
    seen.set(name, repeat + 1);
    return slug === (repeat === 0 ? name : `${name}-${repeat}`);
  });
}

export function PreviewLink({ node: _node, href, children, ...props }: ComponentPropsWithoutRef<'a'> & ExtraProps) {
  const host = useHost();
  const file = useContext(PreviewFileContext);
  const fileTarget = href ? resolveFileHref(href, file) : null;
  if (href && fileTarget) {
    return (
      <FileRefLink {...props} href={href} fileTarget={fileTarget} className={LINK_CLASS}>
        {children}
      </FileRefLink>
    );
  }
  const open = (event: MouseEvent<HTMLAnchorElement>) => {
    if (!href) return;
    event.preventDefault();
    if (href.startsWith('#')) findAnchor(event.currentTarget, href)?.scrollIntoView({ block: 'start' });
    else void host.shell.openExternal(href);
  };
  return (
    <a {...props} href={href} data-testid="markdown-preview-link" className={LINK_CLASS} onClick={open}>
      {children}
    </a>
  );
}

/** A click zooms the image or closes the zoom. A link around the image would open on each of them. */
function keepFromLink(event: MouseEvent) {
  event.preventDefault();
  event.stopPropagation();
}

export function PreviewImage({ node: _node, ...props }: ComponentPropsWithoutRef<'img'> & ExtraProps) {
  const file = useContext(PreviewFileContext);
  const target = typeof props.src === 'string' ? resolveFileHref(props.src, file) : null;
  const path = useViewerAbsolutePath(target && fileUriToPath(target.path));
  if (path === null) return <img {...props} />;
  return (
    <span className="contents" onClick={keepFromLink}>
      <MarkdownImage {...props} src={encodeURI(path)} />
    </span>
  );
}
