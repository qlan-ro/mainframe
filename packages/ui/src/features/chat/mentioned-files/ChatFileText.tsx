import { useLayoutEffect, useRef } from 'react';
import { CodeBlock, CodeBlockContent, CodeBlockLine } from '@/components/ui/code-block';
import { isLargeCode, languageOfPath } from '@/lib/highlighter';
import { useHighlightedCode } from '@/lib/use-highlighted-code';
import { MarkdownBody } from '../parts/markdown-text';

interface Props {
  path: string;
  text: string;
  line?: number;
}

/** A text file with the screen to itself: Markdown as it reads, unless a line of it was asked for, and code numbered. */
export function ChatFileText({ path, text, line }: Props) {
  if (line === undefined && /\.(md|markdown)$/i.test(path))
    return (
      <div className="size-full overflow-auto p-4">
        <MarkdownBody text={text} />
      </div>
    );
  return <CodeFile path={path} text={text} line={line} />;
}

function CodeFile({ path, text, line }: Props) {
  const language = languageOfPath(path);
  const large = isLargeCode(text);
  const lines = useHighlightedCode(large ? '' : text, large ? '' : language);
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const content = root.current?.querySelector('pre');
    if (!content || line === undefined) return;
    const target = content.querySelectorAll('[data-slot="code-block-line"]')[line];
    if (target) target.scrollIntoView({ block: 'center' });
    else content.scrollTop = line * parseFloat(getComputedStyle(content).lineHeight) - content.clientHeight / 2;
  }, [line]);
  return (
    <CodeBlock ref={root} size="sm" className="size-full rounded-none border-0">
      {/* A large file has no line elements, so it finds its line by height: that holds only unwrapped. */}
      <CodeBlockContent wrap={!language && !large} lineNumbers={!large} className="h-full">
        {large
          ? text
          : lines.map((content, index) => (
              <CodeBlockLine
                key={index}
                variant={index === line ? 'highlighted' : 'default'}
                className={index === line ? 'bg-primary/15' : undefined}
              >
                {content}
              </CodeBlockLine>
            ))}
      </CodeBlockContent>
    </CodeBlock>
  );
}
