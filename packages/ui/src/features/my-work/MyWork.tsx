import { type ReactNode, useState } from 'react';
import { BotIcon, LockIcon, PencilIcon, XIcon } from 'lucide-react';
import type { Project } from '@qlan-ro/mainframe-types';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { useProjects } from '@/features/sessions/use-projects';
import { AssignedList, AssignmentLink, type Assignment } from './Assignments';
import { cn } from '@/lib/utils';
import { MemoryEditor } from './MemoryEditor';
import { PersonalItemForm } from './PersonalItemForm';
import { type TodayItem, readToday, writeToday } from './my-work-storage';

export { readGlobalMemory } from './my-work-storage';

interface MyWorkProps {
  children: ReactNode;
  inbox?: ReactNode;
  accountId: string | null;
  assignments: readonly Assignment[];
  openAssignment: (id: string) => void;
}

type PlanProps = Omit<MyWorkProps, 'children'>;
const unsavedToday = new Map<string | null, TodayItem[]>();

export function MyWork({ children, ...plan }: MyWorkProps) {
  return (
    <div className="@container flex size-full min-h-0 min-w-0 flex-1" data-testid="my-work">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col @min-[740px]:flex-row">
        <WorkPlan key={JSON.stringify(plan.accountId)} {...plan} />
        <section
          aria-label="Personal assistant"
          className="flex min-h-0 min-w-0 flex-1 flex-col border-t border-border @min-[740px]:border-t-0 @min-[740px]:border-l"
        >
          <header className="flex min-h-11 shrink-0 items-center gap-2 border-b border-border px-4">
            <BotIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <h2 className="text-sm font-semibold">Personal assistant</h2>
            <span className="ml-auto flex items-center gap-1 text-meta text-muted-foreground">
              <LockIcon className="size-3" aria-hidden="true" /> Private
            </span>
          </header>
          <div className="flex min-h-0 min-w-0 flex-1 flex-col" data-testid="my-work-assistant">
            {children}
          </div>
        </section>
      </div>
    </div>
  );
}

function useToday(accountId: string | null) {
  const [items, setItems] = useState(() => unsavedToday.get(accountId) ?? readToday(accountId));
  const [failed, setFailed] = useState(() => unsavedToday.has(accountId));

  function save(next: TodayItem[]) {
    setItems(next);
    try {
      writeToday(accountId, next);
      unsavedToday.delete(accountId);
      setFailed(false);
    } catch {
      unsavedToday.set(accountId, next);
      setFailed(true);
    }
  }

  return { items, failed, save };
}

function WorkPlan({ inbox, accountId, assignments, openAssignment }: PlanProps) {
  const { projects } = useProjects();
  const { items, failed, save } = useToday(accountId);
  const links = new Map(assignments.map((assignment) => [assignment.id, assignment]));
  const added = new Set(items.flatMap((item) => (item.kind === 'assignment' ? [item.id] : [])));
  const openCount = items.filter((item) => !item.done).length;

  return (
    <section
      aria-label="My Work"
      className="min-h-0 min-w-0 shrink-0 basis-1/2 overflow-auto px-4 py-4 @min-[740px]:basis-[51%] @min-[740px]:px-6"
    >
      <div className="mx-auto max-w-[650px]">
        <header className="mb-3 flex flex-wrap items-center gap-2">
          <h2 className="text-title font-semibold">Today</h2>
          <span className="flex-1 text-meta text-muted-foreground">{openCount} open · Private to you</span>
          <MemoryEditor accountId={accountId} />
        </header>
        {inbox}
        {failed && <TodaySaveError retry={() => save(items)} />}
        {items.length === 0 && <p className="mb-3 text-sm text-muted-foreground">Nothing planned for today.</p>}
        <ul aria-label="Today" className="mb-3">
          {items.map((item, index) => (
            <TodayRow
              key={`${item.kind}:${item.id}`}
              item={item}
              projects={projects}
              assignment={item.kind === 'assignment' ? links.get(item.id) : undefined}
              openAssignment={openAssignment}
              update={(next) => save(items.map((entry, position) => (position === index ? next : entry)))}
              remove={() => save(items.filter((_, position) => position !== index))}
            />
          ))}
        </ul>
        <PersonalItemForm projects={projects} save={(item) => save([...items, item])} />
        <AssignedList
          assignments={assignments}
          added={added}
          openAssignment={openAssignment}
          add={(id) => {
            if (!added.has(id)) save([...items, { kind: 'assignment', id, done: false }]);
          }}
        />
      </div>
    </section>
  );
}

function TodaySaveError({ retry }: { retry: () => void }) {
  return (
    <div className="mb-2 flex flex-wrap items-center gap-2">
      <p role="alert" className="text-meta text-fail">
        Couldn’t save Today to this device.
      </p>
      <Button size="xs" variant="outline" onClick={retry} data-testid="my-work-retry">
        Retry
      </Button>
    </div>
  );
}

interface TodayRowProps {
  item: TodayItem;
  projects: Project[];
  assignment?: Assignment;
  openAssignment: PlanProps['openAssignment'];
  update: (next: TodayItem) => void;
  remove: () => void;
}

function TodayRow(props: TodayRowProps) {
  const { item, projects, update } = props;
  const [editing, setEditing] = useState(false);

  return (
    <li className="border-b border-border py-1" data-testid={`my-work-today-${item.id}`}>
      <TodayRowContent {...props} edit={item.kind === 'personal' && !editing ? () => setEditing(true) : undefined} />
      {editing && item.kind === 'personal' && (
        <PersonalItemForm
          item={item}
          projects={projects}
          cancel={() => setEditing(false)}
          save={(next) => {
            update(next);
            setEditing(false);
          }}
        />
      )}
    </li>
  );
}

function TodayRowContent({
  item,
  projects,
  assignment,
  openAssignment,
  update,
  remove,
  edit,
}: TodayRowProps & { edit?: () => void }) {
  const title = item.kind === 'personal' ? item.title : (assignment?.title ?? 'Assignment unavailable');
  const projectName =
    item.kind === 'personal'
      ? projects.find((project) => project.id === item.projectId)?.name
      : assignment?.projectName;
  const testId = `my-work-today-${item.id}`;

  return (
    <div className="flex min-h-8 items-center gap-2">
      <Checkbox
        checked={item.done}
        aria-label={`Complete ${title}`}
        data-testid={`${testId}-complete`}
        onCheckedChange={(done) => update({ ...item, done: done === true })}
      />
      <TodayLabel {...{ item, assignment, openAssignment, title, projectName, testId }} />
      {edit && (
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={`Edit ${title}`}
          onClick={edit}
          data-testid={`${testId}-edit`}
        >
          <PencilIcon />
        </Button>
      )}
      <Button
        variant="ghost"
        size="icon-xs"
        aria-label={`Remove ${title} from Today`}
        onClick={remove}
        data-testid={`${testId}-remove`}
      >
        <XIcon />
      </Button>
    </div>
  );
}

function TodayLabel({
  item,
  assignment,
  openAssignment,
  title,
  projectName,
  testId,
}: Pick<TodayRowProps, 'item' | 'assignment' | 'openAssignment'> & {
  title: string;
  projectName?: string;
  testId: string;
}) {
  return (
    <div className={cn('min-w-0 flex-1 wrap-anywhere text-sm', item.done && 'text-muted-foreground line-through')}>
      {assignment ? <AssignmentLink assignment={assignment} open={openAssignment} testId={`${testId}-open`} /> : title}
      {projectName && (
        <Badge className="ml-2 inline-flex max-w-full" variant="secondary">
          <span className="truncate">{projectName}</span>
        </Badge>
      )}
    </div>
  );
}
