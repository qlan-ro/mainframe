import { cn } from '@/lib/utils';
import { FOR_THIS_SESSION, type GrantLine } from './permission-grants';
import { GATE_BODY_INSET } from './shared/GateShell';

const BLOCK = cn('pr-4 pb-2 text-meta/[1.45] text-muted-foreground', GATE_BODY_INSET);

interface GrantGroup {
  heading: string;
  lines: GrantLine[];
}

/** Neighbours that say the same but for their subject share one heading. The order stays: a later change acts on an earlier one. */
function grouped(grants: readonly GrantLine[]): GrantGroup[] {
  const groups: GrantGroup[] = [];
  for (const line of grants) {
    const group = groups[groups.length - 1];
    if (group && group.heading === line.heading && !line.startsOver) group.lines.push(line);
    else groups.push({ heading: line.heading, lines: [line] });
  }
  return groups;
}

function Rule({ line: { subject, tool } }: { line: GrantLine }) {
  return (
    <li dir="ltr" className="stored-order font-mono text-meta/5 wrap-anywhere whitespace-pre-wrap text-foreground">
      {tool ? (
        <>
          <span className="text-muted-foreground">{tool}(</span>
          {subject.slice(tool.length + 1, -1)}
          <span className="text-muted-foreground">)</span>
        </>
      ) : (
        subject
      )}
    </li>
  );
}

/**
 * Everything "Always allow" saves, in full, before it is pressed. A long list scrolls by itself, down to its last line.
 * `noteBelow`: a note stands between it and the answers, which have to stay in the card.
 */
export function GrantList({ grants, noteBelow }: { grants: readonly GrantLine[]; noteBelow: boolean }) {
  const [first] = grants;
  if (!first) return null;
  const groups = grouped(grants);
  const plain = groups.length === 1 && first.verb === 'Allow';
  const saved = plain || grants.some((line) => line.where !== FOR_THIS_SESSION);
  const one = saved ? '' : ' this change';
  const count = grants.length === 1 ? one : ` ${grants.length} changes`;
  return (
    <div data-testid="chat-permission-grants" className={BLOCK}>
      <p>
        Always allow {saved ? 'saves' : 'makes'}
        {count}
        {plain && ` ${first.where}`}:
      </p>
      <div
        data-allowed-part="grants"
        data-part-scrolls
        tabIndex={-1}
        className={cn(
          'scroll-fade-y mt-0.5 overflow-auto rounded-sm focus-visible:focus-line-inset',
          noteBelow ? 'max-h-[clamp(5rem,calc(45vh_-_15rem),20rem)]' : 'max-h-[clamp(5rem,calc(45vh_-_13.5rem),20rem)]',
        )}
      >
        {groups.map(({ heading, lines }, index) => {
          const rules = lines.filter((line) => !line.whole);
          return (
            <div key={index} className="not-first:mt-1.5">
              {!plain && <p data-grant-heading>{rules.length > 0 ? `${heading}:` : heading}</p>}
              <ul>
                {rules.map((line, row) => (
                  <Rule key={row} line={line} />
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** What was suggested and is never saved from here, so nothing is dropped in silence. */
export function OmittedList({ omitted, offersAlways }: { omitted: readonly string[]; offersAlways: boolean }) {
  if (omitted.length === 0) return null;
  const inline = omitted.length === 1 && 'inline';
  return (
    <div data-testid="chat-permission-omitted" className={BLOCK}>
      <span>
        {offersAlways
          ? 'Left out of Always allow, and not saved:'
          : 'Always allow is not offered. The agent’s suggestion is not saved from here:'}
      </span>{' '}
      <ul className={cn('mt-0.5', inline)}>
        {omitted.map((line, index) => (
          <li key={index} dir="ltr" className={cn('stored-order wrap-anywhere whitespace-pre-wrap', inline)}>
            {line}
          </li>
        ))}
      </ul>
    </div>
  );
}
