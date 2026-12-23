import { useState, type Ref } from 'react';
import type { Project } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { PersonalItem } from './my-work-storage';

interface Props {
  item?: PersonalItem;
  projects: Project[];
  save: (item: PersonalItem) => void;
  cancel?: () => void;
  titleRef?: Ref<HTMLInputElement>;
}

/** Adds or edits one item. A new item asks for its project only once it has a title. */
export function PersonalItemForm({ item, projects, save, cancel, titleRef }: Props) {
  const [title, setTitle] = useState(item?.title ?? '');
  const [projectId, setProjectId] = useState(item?.projectId ?? null);
  const testId = item ? `my-work-edit-${item.id}` : 'my-work-add';

  function submit() {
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
      }}
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <Input
        ref={titleRef}
        autoFocus={!!item}
        className="h-8 min-w-48 flex-1 text-body md:text-body"
        aria-label={item ? 'Item title' : 'New item for today'}
        placeholder="Add an item"
        value={title}
        onChange={(event) => setTitle(event.target.value)}
        data-testid={`${testId}-title`}
      />
      {(item || title) && (
        <span className="flex min-w-0 items-center gap-2">
          <ProjectSelect projects={projects} projectId={projectId} changeProject={setProjectId} testId={testId} />
          {cancel && (
            <Button size="sm" variant="outline" onClick={cancel} data-testid={`${testId}-cancel`}>
              Cancel
            </Button>
          )}
          <Button type="submit" size="sm" variant="outline" disabled={!title.trim()} data-testid={testId}>
            {item ? 'Save' : 'Add'}
          </Button>
        </span>
      )}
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
