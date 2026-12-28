import { useEffect, useRef } from 'react';
import { SnippetLines, rangeLabel } from '@/features/chat/messages/code-snippet';
import { CodeBlock } from '@/components/ui/code-block';
import { Button } from '@/components/ui/button';
import { X } from 'lucide-react';
import { isMacPlatform } from '@/features/shortcuts/platform';

import { Textarea } from '@/components/ui/textarea';

export interface InlineCommentWidgetProps {
  text: string;
  lineNumber?: number;
  endLine?: number;
  lineContent?: string;
  notice?: string;
  onTextChange: (text: string) => void;
  onSave: () => void;
  onClose: () => void;
  onDelete?: () => void;
  /** Names the lines on top, with ways out, where the code around does not show what the box is for. */
  titled?: boolean;
}

export function InlineCommentWidget({
  text,
  lineNumber,
  endLine,
  lineContent,
  notice,
  onTextChange,
  onSave,
  onClose,
  onDelete,
  titled = false,
}: InlineCommentWidgetProps) {
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    ref.current?.focus();
  }, []);

  const handleSave = () => {
    if (!text.trim()) return;
    onSave();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // ⌘↩ or Ctrl+↩ to submit
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      handleSave();
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    }
  };

  const lineLabel = lineNumber !== undefined ? rangeLabel({ start: lineNumber, end: endLine }) : null;
  const addHint = `${isMacPlatform() ? '⌘↩' : 'Ctrl+↩'} to add`;
  const footerLabel = lineLabel && !titled ? `${lineLabel} · ${addHint}` : addHint;

  return (
    <div
      data-testid="editor-comment-widget"
      data-note-editor
      className="flex whitespace-normal py-[5px] pl-[14px] pr-[14px] font-sans"
    >
      <div className="flex-1 overflow-hidden rounded-md border border-border bg-card shadow-md focus-within:focus-line-inset">
        {titled && (
          <div className="flex items-center gap-2 border-b border-border py-1 pr-1.5 pl-2.5 text-xs text-muted-foreground">
            <span className="font-medium">Comment</span>
            <span className="mr-auto font-mono">{lineLabel}</span>
            <Button
              data-testid="editor-comment-widget-close"
              aria-label="Close comment"
              variant="ghost"
              size="icon-xs"
              onClick={onClose}
            >
              <X />
            </Button>
          </div>
        )}

        {notice && lineContent && (
          <div data-testid="editor-comment-widget-snippet" className="border-b border-border p-2">
            <CodeBlock size="sm">
              <SnippetLines
                className="max-h-30 scroll-fade-y"
                lines={lineContent.split('\n')}
                start={lineNumber ?? 1}
              />
            </CodeBlock>
          </div>
        )}

        {notice && (
          <p
            data-testid="editor-comment-widget-notice"
            className="border-b border-border px-2.5 py-1.5 text-xs text-muted-foreground"
          >
            {notice}
          </p>
        )}

        {/* Textarea — chromeless by design: the card IS the field's frame. */}
        <Textarea
          data-testid="editor-comment-widget-input"
          ref={ref}
          value={text}
          onChange={(e) => onTextChange(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Describe what the agent should know about these lines…"
          className="min-h-13 resize-none rounded-none border-0 bg-transparent px-2.5 py-2 shadow-none focus-visible:border-0 focus-visible:outline-none"
        />

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-end gap-1.5 border-t border-border px-2.5 py-1.5">
          <span className="mr-auto font-mono text-xs text-muted-foreground">{footerLabel}</span>
          {onDelete !== undefined && (
            <Button data-testid="editor-comment-widget-remove" variant="ghost" size="xs" onClick={onDelete}>
              Remove
            </Button>
          )}
          {titled && (
            <Button data-testid="editor-comment-widget-cancel" variant="outline" size="xs" onClick={onClose}>
              Cancel
            </Button>
          )}
          <Button
            data-testid="editor-comment-widget-save"
            size="xs"
            onClick={handleSave}
            disabledReason={text.trim() ? undefined : 'Write a comment first'}
          >
            Add to message
          </Button>
        </div>
      </div>
    </div>
  );
}
