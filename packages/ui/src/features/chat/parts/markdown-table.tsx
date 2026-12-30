/**
 * Markdown table components: wrapper, thead, th, td, tr.
 * Registered into markdownComponents' `table`/`thead`/`th`/`td`/`tr` slots.
 */
import { useState, type ComponentProps } from 'react';
import { isTouchTranscript } from '../transcript-density';
import { labelledCells, readsAsBlocks } from './touch-table';

export function MarkdownTable(props: ComponentProps<'table'>) {
  if (!isTouchTranscript()) return <ScrollingTable {...props} />;
  if (readsAsBlocks(props.children)) return <TableOfBlocks {...props} />;
  return <PinnedTable {...props} />;
}

/** Each row is a block: its first cell names it, and the others stand below with their headings. */
function TableOfBlocks({ children, ...props }: ComponentProps<'table'>) {
  return (
    <table role="table" data-slot="markdown-table-blocks" className="mf-tr-table my-3 rounded-[8px]" {...props}>
      {labelledCells(children)}
    </table>
  );
}

/** The first column stays while the others slide under it. */
function PinnedTable(props: ComponentProps<'table'>) {
  const [slid, setSlid] = useState(false);
  return <ScrollingTable {...props} pinned slid={slid} onSlide={setSlid} />;
}

interface Pinning {
  pinned?: boolean;
  slid?: boolean;
  onSlide?: (slid: boolean) => void;
}

function ScrollingTable({ children, pinned, slid, onSlide, ...props }: ComponentProps<'table'> & Pinning) {
  return (
    <div
      data-slot="markdown-table-scroll"
      role="region"
      aria-label="Table"
      tabIndex={0}
      data-testid="chat-markdown-table-scroll"
      data-pinned={pinned || undefined}
      data-slid={slid || undefined}
      onScroll={onSlide && ((event) => onSlide(event.currentTarget.scrollLeft > 0))}
      className="mf-tr-table my-3 overflow-x-auto rounded-[8px] focus-visible:focus-line-inset"
    >
      <table className="w-full border-collapse text-sm/5" {...props}>
        {children}
      </table>
    </div>
  );
}

export function MarkdownThead({ children, ...props }: ComponentProps<'thead'>) {
  return <thead {...props}>{children}</thead>;
}

export function MarkdownTh({ children, ...props }: ComponentProps<'th'>) {
  return (
    <th className="bg-(--mf-tr-table-header) px-3 py-[7px] text-left font-medium" {...props}>
      {children}
    </th>
  );
}

export function MarkdownTd({ children, ...props }: ComponentProps<'td'> & { 'data-label'?: string }) {
  return (
    <td className="px-3 py-[7px]" {...props}>
      {props['data-label'] === undefined ? children : <span className="min-w-0">{children}</span>}
    </td>
  );
}

export function MarkdownTr({ children, ...props }: ComponentProps<'tr'>) {
  return <tr {...props}>{children}</tr>;
}
