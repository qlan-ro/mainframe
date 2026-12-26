import { FadeLabel } from '@/components/ui/fade-label';
import { Suggestions, useSuggestions } from '@/components/ui/suggestions';
import { TaskStatusIcon } from '../projects/page/TaskStatusIcon';
import { useTodayMatches, type TodayMatch } from './use-today-matches';
import { useState, type Ref } from 'react';
import type { Project } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { PersonalItem, TodayItem } from './my-work-storage';

interface Props {
  item?: PersonalItem;
  projects: Project[];
  items?: TodayItem[];
  pick?: (item: TodayItem) => void;
  save: (item: PersonalItem) => void;
  cancel?: () => void;
  titleRef?: Ref<HTMLInputElement>;
}

/** Adds or edits one item. A new item asks for its project only once it has a title. */
export function PersonalItemForm({ item, items = [], pick, projects, save, cancel, titleRef }: Props) {
  const [title, setTitle] = useState(item?.title ?? '');
  const [projectId, setProjectId] = useState(item?.projectId ?? null);
  const testId = item ? `my-work-edit-${item.id}` : 'my-work-add';

  const matches = useTodayMatches(
    item ? '' : title,
    projects.filter((p) => !projectId || p.id === projectId),
    items,
  );
  const field = useSuggestions({
    items: matches,
    idOf: (match) => match.item.id,
    pick: (match) => {
      pick?.(match.item);
      setTitle('');
      setProjectId(null);
    },
  });
  function submit() {
    if (!title.trim()) return;
    const { id, done } = item ?? { id: crypto.randomUUID(), done: false };
    save({ kind: 'personal', id, done, title: title.trim(), projectId });
    if (item) return;
    setTitle('');
    setProjectId(null);
  }

  const form = (
    <form
      className="flex flex-wrap items-center gap-2 py-1"
      onKeyDown={(event) => {
        if (event.key === 'Escape') cancel?.();
      }}
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <Input
        ref={titleRef}
        autoFocus={!!item}
        className="h-8 min-w-48 flex-1 text-body"
        aria-label={item ? 'Item title' : 'New item for today'}
        placeholder={item || items.length > 0 ? 'Add an item' : 'Plan something for today'}
        value={title}
        {...(item ? {} : field.inputProps)}
        onChange={(event) => {
          setTitle(event.target.value);
          field.typed();
        }}
        data-testid={`${testId}-title`}
      />
      {(item || title) && (
        <span className="flex min-w-0 items-center gap-2">
          <ProjectSelect projects={projects} projectId={projectId} changeProject={setProjectId} testId={testId} />
          {!item && (
            <Button
              type="submit"
              variant="outline"
              disabledReason={title.trim() ? undefined : 'Write something first'}
              data-testid={testId}
            >
              Add
            </Button>
          )}
        </span>
      )}
    </form>
  );
  if (item) return form;
  return (
    <Suggestions
      list={field.list}
      label="Open tasks"
      heading="Open tasks"
      testIdOf={(match) => 'my-work-match-' + match.item.id}
      row={(match) => <TaskMatch {...match} />}
    >
      {form}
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

function ProjectSelect({
  projects,
  projectId,
  changeProject,
  testId,
}: {
  projects: Project[];
  projectId: string | null;
  changeProject: (id: string | null) => void;
  testId: string;
}) {
  const unavailable = projectId !== null && !projects.some((project) => project.id === projectId);
  return (
    <Select
      value={JSON.stringify(projectId)}
      onValueChange={(value) => changeProject(JSON.parse(value) as string | null)}
    >
      <SelectTrigger size="sm" className="max-w-40" aria-label="Project" data-testid={`${testId}-project`}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="null">No project</SelectItem>
        {unavailable && <SelectItem value={JSON.stringify(projectId)}>Unavailable project</SelectItem>}
        {projects.map((project) => (
          <SelectItem key={project.id} value={JSON.stringify(project.id)}>
            {project.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
