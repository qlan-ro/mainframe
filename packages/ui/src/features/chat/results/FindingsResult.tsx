/** The findings of a review or an audit as one table, worst first. */
import { useMemo, useState } from 'react';
import type { Finding, ShownFindings } from '@qlan-ro/mainframe-types';
import { cn } from '@/lib/utils';
import { FileRefLink } from '../parts/FileRefLink';
import { MarkdownTable, MarkdownTd, MarkdownTh, MarkdownThead, MarkdownTr } from '../parts/markdown-table';
import { ChatFileBasesContext } from '../tools/chat-file-bases';
import { isTouchTranscript } from '../transcript-density';
import { FLUSH_TABLE } from './flush-table';

const SHOWN_FIRST = 5;
const RANK = { high: 0, medium: 1, low: 2 } as const;
const DOT = { high: 'bg-fail', medium: 'bg-warning-dot', low: 'bg-faint' } as const;

function Where({ path, line, linked }: Pick<Finding, 'path' | 'line'> & { linked: boolean }) {
  if (!path) return null;
  const position = line ? `:${line}` : '';
  if (!linked) return <span className="wrap-anywhere">{path + position}</span>;
  return (
    <FileRefLink
      href={path + position}
      fileTarget={{ path, ...(line && { line: line - 1, character: 0 }) }}
      className="whitespace-nowrap"
    >
      {path.slice(path.lastIndexOf('/') + 1) + position}
    </FileRefLink>
  );
}

function FindingRow({ finding: { severity, text, path, line }, linked }: { finding: Finding; linked: boolean }) {
  return (
    <MarkdownTr>
      <MarkdownTd>
        <span className="flex gap-2.5">
          <i
            role="img"
            aria-label={`${severity} severity`}
            className={`mt-1.5 size-2 shrink-0 rounded-full ${DOT[severity]}`}
          />
          <span className="min-w-0 wrap-anywhere">{text}</span>
        </span>
      </MarkdownTd>
      <MarkdownTd>
        <Where path={path} line={line} linked={linked} />
      </MarkdownTd>
    </MarkdownTr>
  );
}

export function FindingsResult({ shown: { findings, folder }, id }: { shown: ShownFindings; id: string }) {
  const [all, setAll] = useState(false);
  const ranked = useMemo(() => [...findings].sort((a, b) => RANK[a.severity] - RANK[b.severity]), [findings]);
  // The paths are the session's, which can work in another folder than this chat.
  const bases = useMemo(() => ({ worktreePath: folder ?? undefined }), [folder]);
  const cut = !all && ranked.length > SHOWN_FIRST;
  return (
    <ChatFileBasesContext.Provider value={bases}>
      <div className={FLUSH_TABLE}>
        <MarkdownTable>
          <MarkdownThead>
            <MarkdownTr>
              <MarkdownTh>Finding</MarkdownTh>
              <MarkdownTh>Where</MarkdownTh>
            </MarkdownTr>
          </MarkdownThead>
          <tbody>
            {(cut ? ranked.slice(0, SHOWN_FIRST) : ranked).map((finding, index) => (
              <FindingRow key={index} finding={finding} linked={folder !== null} />
            ))}
          </tbody>
        </MarkdownTable>
        {cut && (
          <button
            type="button"
            data-testid={`shown-findings-all-${id}`}
            onClick={() => setAll(true)}
            className={cn(
              'w-full pl-4.5 text-left text-sm/5 text-muted-foreground hover:text-foreground focus-visible:focus-line-inset',
              // The phone's table has a frame of its own.
              isTouchTranscript() ? 'min-h-11' : 'border-t border-border py-[7px]',
            )}
          >
            Show all {ranked.length}
          </button>
        )}
      </div>
    </ChatFileBasesContext.Provider>
  );
}
