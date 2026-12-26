import { FadeLabel } from '@/components/ui/fade-label';
import { useTodayMatches } from './use-today-matches';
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

  const [index, highlight] = useState(-1);
  const matches = useTodayMatches(
    item ? '' : title,
    projects.filter((p) => !projectId || p.id === projectId).map((p) => p.id),
    items,
  );
  function choose(entry: TodayItem) {
    pick?.(entry);
    setTitle('');
    setProjectId(null);
    highlight(-1);
  }
  function submit() {
    if (matches[index]) return choose(matches[index].item);
    if (!title.trim()) return;
    const { id, done } = item ?? { id: crypto.randomUUID(), done: false };
    save({ kind: 'personal', id, done, title: title.trim(), projectId });
    if (item) return;
    setTitle('');
    setProjectId(null);
  }

  return (
    <form
      className="flex flex-wrap items-center gap-2 py-1"
      onKeyDown={(event) => {
        if (event.key === 'Escape') cancel?.();
        if (
          matches.length &&
          event.target instanceof HTMLInputElement &&
          ['ArrowDown', 'ArrowUp'].includes(event.key)
        ) {
          event.preventDefault();
          highlight(Math.max(-1, Math.min(matches.length - 1, index + (event.key === 'ArrowDown' ? 1 : -1))));
        }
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
        onChange={(event) => {
          setTitle(event.target.value);
          highlight(-1);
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
      {matches.map(({ title: name, item: entry }, i) => (
        <Button
          type="button"
          key={entry.id}
          data-testid={'my-work-match-' + entry.id}
          variant="ghost"
          aria-current={index === i}
          className="w-full justify-start aria-current:bg-muted"
          onClick={() => choose(entry)}
        >
          <FadeLabel>{name}</FadeLabel>
        </Button>
      ))}
    </form>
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
