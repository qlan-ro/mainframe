import type { ComponentProps } from 'react';
import remarkGfm from 'remark-gfm';
import { Streamdown } from 'streamdown';
import { InertLink } from '../chat/links/InertLink';
import { MARKDOWN_ROOT_CLASS, markdownComponents } from '../chat/parts/markdown-text';

type Node = { node?: unknown };

/** Loading a remote image would tell its host who is reading. */
function InertImage({ alt }: ComponentProps<'img'> & Node) {
  return <span className="text-muted-foreground">[Image{alt ? `: ${alt}` : ''}]</span>;
}

const components = { ...markdownComponents, a: InertLink, img: InertImage };
const PLUGINS = [remarkGfm];

/** A reply from a teammate's session: the transcript's own formatting, with nothing in it that acts. */
export function SharedMarkdown({ text, writing }: { text: string; writing: boolean }) {
  return (
    <div className="mf-prose mf-tr-answer min-w-0 wrap-break-word">
      <Streamdown
        className={MARKDOWN_ROOT_CLASS}
        components={components}
        remarkPlugins={PLUGINS}
        rehypePlugins={[]}
        parseIncompleteMarkdown={writing}
        data-running={writing}
        controls={false}
        linkSafety={{ enabled: false }}
      >
        {text}
      </Streamdown>
    </div>
  );
}
