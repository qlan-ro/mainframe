import { useContext, type AnchorHTMLAttributes } from 'react';
import { PreviewFileContext, PreviewImage, PreviewLink } from '@/features/editor/markdown-preview-links';
import { resolveFileHref } from '@/lib/files/file-href';
import { FileRefLink } from '../parts/FileRefLink';
import { MarkdownBody, markdownComponents, withoutNode } from '../parts/markdown-text';
import { SmartLink } from '../smart-actions/SmartLink';

function FileLink({ href = '', ...props }: AnchorHTMLAttributes<HTMLAnchorElement>) {
  const file = useContext(PreviewFileContext);
  if (href.startsWith('#')) return <PreviewLink {...props} href={href} />;
  const fileTarget = resolveFileHref(href, file);
  return fileTarget ? (
    <FileRefLink {...props} href={href} fileTarget={fileTarget} />
  ) : (
    <SmartLink {...props} href={href} />
  );
}

const FILE_COMPONENTS = { ...markdownComponents, a: withoutNode(FileLink), img: withoutNode(PreviewImage) };

/** A Markdown file as it reads. Its links and pictures start from the folder it is in. */
export function FileMarkdown({ path, text }: { path: string; text: string }) {
  return (
    <div data-file-markdown className="mf-editor-selectable size-full overflow-auto p-4">
      <PreviewFileContext value={path}>
        <MarkdownBody text={text} components={FILE_COMPONENTS} />
      </PreviewFileContext>
    </div>
  );
}
