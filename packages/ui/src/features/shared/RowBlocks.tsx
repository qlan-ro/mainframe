import { useEffect, useRef, useState, type ReactNode } from 'react';

const blockSize = 32;
interface Props<T> {
  rows: T[];
  renderRow: (item: T, index: number) => ReactNode;
  keep?: (item: T) => boolean;
  tableColumns?: number;
  rowSpacing?: (item: T) => number;
}

export function RowBlocks<T>({ rows, ...props }: Props<T>) {
  if (rows.length <= blockSize) {
    const content = rows.map(props.renderRow);
    return props.tableColumns ? <tbody>{content}</tbody> : <>{content}</>;
  }
  return Array.from({ length: Math.ceil(rows.length / blockSize) }, (_, i) => {
    const start = i * blockSize;
    return <RowBlock key={start} start={start} rows={rows.slice(start, start + blockSize)} {...props} />;
  });
}

function RowBlock<T>({ rows, start, renderRow, keep, tableColumns, rowSpacing }: Props<T> & { start: number }) {
  const ref = useRef<HTMLElement | null>(null);
  const attach = (element: HTMLElement | null) => {
    ref.current = element;
  };
  const [near, setNear] = useState(start === 0);
  useEffect(() => {
    const node = ref.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry) setNear(entry.isIntersecting);
      },
      { root: node.closest('[data-row-viewport]'), rootMargin: '320px 0px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const shown = near || (keep && rows.some(keep));
  const children = shown ? rows.map((row, index) => renderRow(row, start + index)) : null;
  // A collapsed table row has the same seven spacing units plus its shared border.
  const units = rowSpacing ? rows.reduce((sum, row) => sum + rowSpacing(row), 0) : rows.length * 7;
  const height = `calc(var(--spacing) * ${units} + ${tableColumns ? rows.length : 0}px)`;
  if (tableColumns)
    return (
      <tbody ref={attach}>
        {children ?? (
          <tr aria-hidden="true" style={{ height }}>
            <td colSpan={tableColumns} className="p-0" />
          </tr>
        )}
      </tbody>
    );
  return (
    <div ref={attach} style={shown ? undefined : { height }}>
      {children}
    </div>
  );
}
