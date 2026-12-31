/** Numbers over time as bars or a line, the last one highlighted. */
import type { ShownChart } from '@qlan-ro/mainframe-types';
import { cn } from '@/lib/utils';
import { MarkdownTable, MarkdownTd, MarkdownTh, MarkdownThead, MarkdownTr } from '../parts/markdown-table';
import { heights, labelStep, namesValue, valueText } from './chart-shape';
import { FLUSH_TABLE } from './flush-table';

const percent = (share: number) => `${share * 100}%`;

/** Centred on its point. Where the points stand close, one at an end keeps inside the chart. */
function sideOf(index: number, count: number, crowded: boolean): string {
  if (crowded && index === count - 1) return 'right-0';
  if (crowded && index === 0) return 'left-0';
  return 'left-1/2 -translate-x-1/2';
}

function Line({ shares }: { shares: readonly number[] }) {
  const at = shares.map((share, index) => `${((index + 0.5) / shares.length) * 100},${(1 - share) * 100}`);
  return (
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible">
      <polyline
        points={at.join(' ')}
        fill="none"
        stroke="var(--accent-fill)"
        strokeWidth="2"
        strokeLinejoin="round"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

function Mark({ share, line, last }: { share: number; line: boolean; last: boolean }) {
  if (!line)
    return (
      <span
        className={cn('w-2/5 max-w-7 min-w-0.5 rounded-t-[4px]', last ? 'bg-accent-fill' : 'bg-input')}
        style={{ height: percent(share) }}
      />
    );
  return (
    last && (
      <span
        className="absolute left-1/2 size-2 -translate-x-1/2 translate-y-1/2 rounded-full bg-accent-fill"
        style={{ bottom: percent(share) }}
      />
    )
  );
}

function Plot({ points, style }: Pick<ShownChart, 'points' | 'style'>) {
  const line = style === 'line';
  const shares = heights(points, line);
  const step = labelStep(points);
  const count = points.length;
  const place = (index: number) => sideOf(index, count, step > 1);
  return (
    <div aria-hidden className={cn('pt-7', line && 'pt-9')}>
      <div className={cn('border-b border-border', line && 'pb-2')}>
        <div className="relative flex h-26">
          {line && <Line shares={shares} />}
          {points.map((point, index) => (
            <span key={index} className="group/point relative flex min-w-0 flex-1 items-end justify-center">
              <Mark share={shares[index]!} line={line} last={index === count - 1} />
              <span
                className={cn(
                  'pointer-events-none absolute mb-1.5 text-meta whitespace-nowrap tabular-nums',
                  place(index),
                  index === count - 1 ? 'font-semibold text-foreground' : 'text-muted-foreground',
                  !namesValue(index, count, line) &&
                    'z-10 rounded-sm bg-background px-1 opacity-0 group-hover/point:opacity-100',
                )}
                style={{ bottom: percent(shares[index]!) }}
              >
                {valueText(point)}
              </span>
            </span>
          ))}
        </div>
      </div>
      <div className="flex h-6 items-end">
        {points.map(({ label }, index) => (
          <span key={index} className="relative h-4 min-w-0 flex-1">
            {(count - 1 - index) % step === 0 && (
              <span className={cn('absolute text-meta whitespace-nowrap text-muted-foreground', place(index))}>
                {label}
              </span>
            )}
          </span>
        ))}
      </div>
    </div>
  );
}

const NUMBER = 'block text-right tabular-nums';

function Figures({ columns, rows }: NonNullable<ShownChart['table']>) {
  const cell = (text: string, column: number) => (column ? <span className={NUMBER}>{text}</span> : text);
  return (
    <div className={FLUSH_TABLE}>
      <MarkdownTable>
        <MarkdownThead>
          <MarkdownTr>
            {columns.map((text, column) => (
              <MarkdownTh key={column}>{cell(text, column)}</MarkdownTh>
            ))}
          </MarkdownTr>
        </MarkdownThead>
        <tbody>
          {rows.map((row, index) => (
            <MarkdownTr key={index}>
              {row.map((text, column) => (
                <MarkdownTd key={column}>{cell(text, column)}</MarkdownTd>
              ))}
            </MarkdownTr>
          ))}
        </tbody>
      </MarkdownTable>
    </div>
  );
}

export function ChartResult({ chart: { title, points, style, table } }: { chart: ShownChart }) {
  return (
    <div className="flex flex-col gap-3">
      <figure>
        <figcaption className="sr-only">{title}</figcaption>
        <ul className="sr-only">
          {points.map((point, index) => (
            <li key={index}>
              {point.label}: {valueText(point)}
            </li>
          ))}
        </ul>
        <Plot points={points} style={style} />
      </figure>
      {table && <Figures {...table} />}
    </div>
  );
}
