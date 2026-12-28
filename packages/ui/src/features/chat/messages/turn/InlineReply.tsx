import type { ReactNode } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

const cell = ({ children }: { children?: ReactNode }) => <>{children} </>;
const COMPONENTS = {
  code: ({ children }: { children?: ReactNode }) => (
    <code className="mf-tr-mono rounded-sm bg-muted px-1">{children}</code>
  ),
  td: cell,
  th: cell,
};

/** The start of a reply on one line: its words, with code kept as code. */
export function InlineReply({ text }: { text: string }) {
  return (
    <Markdown
      remarkPlugins={[remarkGfm]}
      allowedElements={['code', 'td', 'th']}
      unwrapDisallowed
      components={COMPONENTS}
    >
      {text}
    </Markdown>
  );
}
