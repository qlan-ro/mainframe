/**
 * Code in markdown: fenced blocks through shadcn's Code Block, inline spans as
 * the transcript's code chip. A fence or span whose whole content is one known
 * `/instruction` renders as its instruction chip instead.
 *
 * The parser hands a fence to `pre` with the rendered `code` element as its only
 * child, so `MarkdownPre` reads the language and text from that child and never
 * renders it. `code` is therefore only ever reached for inline spans.
 */
import { isValidElement, useState, type ComponentProps, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { isLargeCode } from '@/lib/highlighter';
import { useHighlightedCode } from '@/lib/use-highlighted-code';
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockLine,
  CodeBlockTitle,
} from '@/components/ui/code-block';
import { PutInTerminal } from './PutInTerminal';
import { REPLY_PATHS } from './reply-paths';
import { ReplyPaths } from './ReplyPaths';
import { textOf } from './text-of';
import { isDrawing, TextDrawing } from './TextDrawing';
import { isTouchTranscript } from '../transcript-density';
import { WrapToggle } from '../tools/bodies/code-frame';
import { InstructionChip } from '../smart-actions/InstructionChip';
import { useInstructionChipForLine } from '../smart-actions/use-instruction-chip';

function languageOf(className: unknown): string | undefined {
  return typeof className === 'string' ? /language-(\S+)/.exec(className)?.[1] : undefined;
}

/** The label the header shows: the fence's language as written, or "text". */
function displayLanguage(language: string | undefined): string {
  return language && language !== 'unknown' && language !== 'text' ? language : 'text';
}

/**
 * A fence as shadcn's docs put one in a message: the compact Code Block tool output uses,
 * with the language as its title, the wrap toggle and Copy, and the component's own
 * spacing. It is highlighted through `useHighlightedCode`, so while the fence streams
 * only its new lines are tokenized. Past the size limits (`isLargeCode`) it is one plain
 * text node: no numbers, no per-line elements, no tokenizing.
 */
export function MarkdownCodeBlock(props: MarkdownCodeBlockProps) {
  if (isTouchTranscript() && isDrawing(props.code, props.language)) return <TextDrawing drawing={props.code} />;
  return <Fence {...props} />;
}

interface MarkdownCodeBlockProps {
  code: string;
  language?: string;
  compact?: boolean;
}

function Fence({ code, language, compact }: MarkdownCodeBlockProps) {
  const large = isLargeCode(code);
  // No language for a large block: the hook then never loads or runs Shiki.
  const lines = useHighlightedCode(code, large ? '' : (language ?? ''));
  const [wrap, setWrap] = useState(isTouchTranscript);
  const short = compact && code.split('\n', 4).length <= 3;
  const actions = (
    <>
      {compact && <PutInTerminal code={code} language={language} />}
      <CodeBlockCopyButton value={code} data-testid="chat-code-copy" />
    </>
  );
  return (
    <CodeBlock
      size="sm"
      className="mf-tr-fence my-3 rounded-[16px] border-0 bg-bubble-tinted"
      data-testid="chat-code-block"
    >
      {short ? (
        <CodeBlockActions>{actions}</CodeBlockActions>
      ) : (
        <CodeBlockHeader>
          <CodeBlockTitle>{displayLanguage(language)}</CodeBlockTitle>
          <CodeBlockActions>
            <WrapToggle wrap={wrap} onToggle={() => setWrap(!wrap)} testId="chat-code-wrap" />
            {actions}
          </CodeBlockActions>
        </CodeBlockHeader>
      )}
      {large ? (
        <CodeBlockContent className={short ? 'pe-17!' : undefined} wrap={short || wrap} data-plain>
          {code}
        </CodeBlockContent>
      ) : (
        <CodeBlockContent className={short ? 'pe-17!' : undefined} wrap={short || wrap} lineNumbers={!short}>
          {lines.map((line, i) => (
            <CodeBlockLine key={i}>{line}</CodeBlockLine>
          ))}
        </CodeBlockContent>
      )}
    </CodeBlock>
  );
}

/**
 * A fence's code and language, read from the `code` element the parser puts as a `pre`'s
 * only child; null when the child is anything else. A fence with no language is still a
 * fence: only its `pre` says so, since its `code` carries no class.
 */
export function fenceOf(children: ReactNode): { code: string; language?: string } | null {
  const child = isValidElement<{ className?: unknown; children?: ReactNode }>(children) ? children : null;
  if (!child) return null;
  // The parser ends a fence's text with its closing newline; it is no line of code.
  return { code: textOf(child.props.children).replace(/\n$/, ''), language: languageOf(child.props.className) };
}

export function MarkdownPre({ children }: ComponentProps<'pre'>) {
  const fence = fenceOf(children);
  const chip = useInstructionChipForLine(fence?.code ?? '');
  if (!fence) return <pre>{children}</pre>;
  if (chip) return <InstructionChip target={chip} variant="block" />;
  return <MarkdownCodeBlock compact code={fence.code} language={fence.language} />;
}

export function MarkdownInlineCode({
  className,
  children,
  [REPLY_PATHS]: scan,
  ...props
}: ComponentProps<'code'> & { [REPLY_PATHS]?: boolean }) {
  const chip = useInstructionChipForLine(children);
  if (chip) return <InstructionChip target={chip} />;
  const code = (content: ReactNode) => (
    <code
      className={cn(
        'aui-md-inline-code mf-tr-code rounded-[5px] bg-mf-tr-code px-[5px] py-px font-mono text-foreground',
        className,
      )}
      {...props}
    >
      {content}
    </code>
  );
  return scan && typeof children === 'string' ? <ReplyPaths text={children} inlineCode={code} /> : code(children);
}
