/** The two lists of "Free up space": what can go, and what stays with its reason. */
import { useId, useState, type ReactNode } from 'react';
import { ChevronRightIcon } from 'lucide-react';
import type { WorktreeSpace } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { FadeLabel } from '@/components/ui/fade-label';
import { cn } from '@/lib/utils';
import { diskSize, roundDiskSize, sizeOf } from './disk-size';

const SHOWN = 3;

function Row({ worktree }: { worktree: WorktreeSpace }) {
  const { title, bytes, stays } = worktree;
  return (
    <li className="flex min-w-0 items-baseline gap-4 py-1.5">
      <FadeLabel className="min-w-0 flex-1">{title}</FadeLabel>
      {stays && !stays.usedThisWeek && (
        <FadeLabel className="max-w-1/2 shrink-0 text-muted-foreground">{stays.reason}</FadeLabel>
      )}
      <Size bytes={bytes} />
    </li>
  );
}

const Size = ({ bytes }: { bytes: number }) => (
  <span className="min-w-14 shrink-0 text-right text-muted-foreground tabular-nums">{diskSize(bytes)}</span>
);

function Rest({ worktrees, label, testId }: { worktrees: WorktreeSpace[]; label: string; testId: string }) {
  const [open, setOpen] = useState(false);
  const list = useId();
  if (worktrees.length === 0) return null;
  return (
    <>
      <div className="flex items-baseline gap-4 py-1.5">
        <Button
          variant="link"
          className="mr-auto h-auto gap-1 rounded-sm border-0 p-0 text-body font-normal text-muted-foreground no-underline hover:text-foreground hover:no-underline"
          aria-expanded={open}
          aria-controls={list}
          data-testid={testId}
          onClick={() => setOpen(!open)}
        >
          {label}
          <ChevronRightIcon aria-hidden className={cn('size-3.5', open && 'rotate-90')} />
        </Button>
        <Size bytes={sizeOf(worktrees)} />
      </div>
      <ul id={list} hidden={!open}>
        {open && worktrees.map((worktree) => <Row key={worktree.path} worktree={worktree} />)}
      </ul>
    </>
  );
}

interface GroupProps {
  title: ReactNode;
  note: string;
  worktrees: WorktreeSpace[];
  testId: string;
  check?: ReactNode;
}

function Group({ title, note, worktrees, testId, check }: GroupProps) {
  const recent = worktrees.filter(({ stays }) => stays?.usedThisWeek);
  const named = worktrees.filter(({ stays }) => !stays?.usedThisWeek);
  // One hidden row would take as much space as its "1 more".
  const shown = named.length === SHOWN + 1 ? SHOWN + 1 : SHOWN;
  return (
    <section data-testid={testId} className="grid grid-cols-[1rem_minmax(0,1fr)] gap-x-2.5 text-body">
      <div className="pt-0.5">{check}</div>
      <div>
        <div className="flex items-baseline gap-4 font-medium">
          <span className="flex-1">{title}</span>
          <span className="tabular-nums">{roundDiskSize(sizeOf(worktrees))}</span>
        </div>
        <p className="mb-1.5 text-muted-foreground">{note}</p>
        <ul>
          {named.slice(0, shown).map((worktree) => (
            <Row key={worktree.path} worktree={worktree} />
          ))}
        </ul>
        <Rest worktrees={named.slice(shown)} label={`${named.length - shown} more`} testId={`${testId}-more`} />
        <Rest worktrees={recent} label={`${recent.length} used this week`} testId={`${testId}-recent`} />
      </div>
    </section>
  );
}

interface CanGoProps {
  worktrees: WorktreeSpace[];
  checked: boolean;
  disabled: boolean;
  onChange: (checked: boolean) => void;
}

export function CanGo({ worktrees, checked, disabled, onChange }: CanGoProps) {
  if (worktrees.length === 0) return null;
  return (
    <Group
      testId="free-space-can-go"
      title={<label htmlFor="free-space-check">{worktrees.length} can go</label>}
      note={
        worktrees.length === 1
          ? 'All its work is saved on a branch, and the branch stays.'
          : 'All their work is saved on a branch, and the branch stays.'
      }
      worktrees={worktrees}
      check={
        <Checkbox
          id="free-space-check"
          data-testid="free-space-check"
          checked={checked}
          disabled={disabled}
          onCheckedChange={(next) => onChange(next === true)}
        />
      }
    />
  );
}

export function Stay({ worktrees }: { worktrees: WorktreeSpace[] }) {
  if (worktrees.length === 0) return null;
  const one = worktrees.length === 1;
  return (
    <Group
      testId="free-space-stay"
      title={`${worktrees.length} ${one ? 'stays' : 'stay'}`}
      note={
        one
          ? 'It holds work that is nowhere else, or you used it this week.'
          : 'They hold work that is nowhere else, or you used them this week.'
      }
      worktrees={worktrees}
    />
  );
}
