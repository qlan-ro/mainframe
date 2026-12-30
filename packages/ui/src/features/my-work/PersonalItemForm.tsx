import { FadeLabel } from '@/components/ui/fade-label';
import { Suggestions, useSuggestions } from '@/components/ui/suggestions';
import { TaskStatusIcon } from '../projects/page/TaskStatusIcon';
import { useTodayMatches, type TodayMatch } from './use-today-matches';
import { useState, type Ref } from 'react';
import { PlusIcon } from 'lucide-react';
import type { Project } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import type { PersonalItem, TodayItem } from './my-work-storage';
import { ProjectSelect } from './ProjectSelect';

interface Props {
  projects: Project[];
  items: TodayItem[];
  pick: (item: TodayItem) => void;
  save: (item: PersonalItem) => void;
  titleRef?: Ref<HTMLInputElement>;
}

/** Adds one item. It asks for a project only once it has a title. */
export function PersonalItemForm({ items, pick, projects, save, titleRef }: Props) {
  const [title, setTitle] = useState('');
  const [projectId, setProjectId] = useState<string | null>(null);
  const testId = 'my-work-add';

  const matches = useTodayMatches(
    title,
    projects.filter((p) => !projectId || p.id === projectId),
    items,
  );
  const field = useSuggestions({
    items: matches,
    idOf: (match) => match.item.id,
    pick: (match) => {
      pick(match.item);
      setTitle('');
      setProjectId(null);
    },
  });
  function submit() {
    if (!title.trim()) return;
    save({ kind: 'personal', id: crypto.randomUUID(), done: false, title: title.trim(), projectId });
    setTitle('');
    setProjectId(null);
  }

  return (
    <Suggestions
      list={field.list}
      label="Open tasks"
      heading="Open tasks"
      testIdOf={(match) => 'my-work-match-' + match.item.id}
      row={(match) => <TaskMatch {...match} />}
    >
      <form
        className="-mx-2 flex min-h-7.5 flex-wrap items-center gap-x-2.5 rounded-[7px] px-2 text-body hover:bg-sidebar-accent has-[input:focus-visible]:focus-line-inset"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <label className="flex h-7.5 min-w-60 flex-1 cursor-text items-center gap-2.5">
          <PlusIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          <input
            ref={titleRef}
            data-noring
            className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted-foreground"
            aria-label="New item for today"
            placeholder={items.length > 0 ? 'Add an item' : 'Plan something for today'}
            value={title}
            {...field.inputProps}
            onChange={(event) => {
              setTitle(event.target.value);
              field.typed();
            }}
            data-testid={`${testId}-title`}
          />
        </label>
        {title && (
          <span className="ml-auto flex h-7.5 min-w-0 items-center gap-1">
            <ProjectSelect
              bare
              projects={projects}
              projectId={projectId}
              changeProject={setProjectId}
              testId={testId}
            />
            <Button
              type="submit"
              variant="ghost"
              size="xs"
              className="-mr-1"
              disabledReason={title.trim() ? undefined : 'Write something first'}
              data-testid={testId}
            >
              Add
            </Button>
          </span>
        )}
      </form>
    </Suggestions>
  );
}

function TaskMatch({ title, status, owner, project }: TodayMatch) {
  const detail = 'text-meta text-muted-foreground @md/suggestions:w-28 @md/suggestions:text-right';
  return (
    <>
      <TaskStatusIcon status={status} />
      <span className="flex min-w-0 flex-1 flex-col @md/suggestions:flex-row @md/suggestions:items-center @md/suggestions:gap-3">
        <FadeLabel className="flex-1">{title}</FadeLabel>
        <span className="flex min-w-0 gap-3">
          <FadeLabel className={detail}>{owner}</FadeLabel>
          <FadeLabel className={detail}>{project}</FadeLabel>
        </span>
      </span>
    </>
  );
}
