import { useState, type ReactNode } from 'react';
import type { Project } from '@qlan-ro/mainframe-types';
import type { PersonalItem } from './my-work-storage';
import { ProjectSelect } from './ProjectSelect';

interface Props {
  item: PersonalItem;
  /** The row's own checkbox, which stays while its text is edited. */
  checkbox: ReactNode;
  projects: Project[];
  save: (item: PersonalItem) => void;
  cancel: () => void;
}

/** An item's row while its text is edited: Enter keeps the change, Escape drops it. */
export function PersonalItemEdit({ item, checkbox, projects, save, cancel }: Props) {
  const [title, setTitle] = useState(item.title);
  const [projectId, setProjectId] = useState(item.projectId);
  const testId = `my-work-edit-${item.id}`;
  return (
    <form
      className="-mx-2 flex min-h-7.5 items-center gap-2.5 rounded-[7px] px-2 text-body has-[input:focus-visible]:focus-line-inset"
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        // The Overview around it can be floating, and would leave on the same key.
        event.preventDefault();
        cancel();
      }}
      onSubmit={(event) => {
        event.preventDefault();
        if (title.trim()) save({ ...item, title: title.trim(), projectId });
      }}
    >
      <span className="flex w-4 shrink-0 justify-center">{checkbox}</span>
      <input
        autoFocus
        data-noring
        className="min-w-0 flex-1 bg-transparent outline-none"
        aria-label="Item title"
        value={title}
        onChange={(event) => setTitle(event.target.value)}
        data-testid={`${testId}-title`}
      />
      <ProjectSelect bare projects={projects} projectId={projectId} changeProject={setProjectId} testId={testId} />
    </form>
  );
}
