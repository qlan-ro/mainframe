import type { ReactNode } from 'react';
import { EyeIcon, LockIcon } from 'lucide-react';

interface InviteAccessProps {
  first: boolean;
  project: { id: string; name: string };
  /** What the project already has, while it isn't shared yet. */
  children?: ReactNode;
}

export function InviteAccess({ project, first, children }: InviteAccessProps) {
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-lg border border-border p-3" data-testid="cloud-team-preview-shared">
          <h3 className="mb-2 flex items-center gap-1.5 text-sm font-medium">
            <EyeIcon className="size-3.5 text-muted-foreground" aria-hidden="true" />
            {first ? 'Future shared work' : 'What members can see'}
          </h3>
          <ul className="list-disc space-y-1 pl-4 text-meta text-muted-foreground">
            <li>Project name: {project.name}</li>
            <li>
              Project ID: <span className="break-all font-mono">{project.id}</span>
            </li>
            <li>Members, shared issues and comments</li>
            <li>Published artifacts, bot templates, team instructions and project knowledge</li>
            <li>Sessions shared with the whole project</li>
          </ul>
        </div>
        <div className="rounded-lg border border-border p-3" data-testid="cloud-team-preview-local">
          <h3 className="mb-2 flex items-center gap-1.5 text-sm font-medium">
            <LockIcon className="size-3.5 text-muted-foreground" aria-hidden="true" />
            What stays private
          </h3>
          <ul className="list-disc space-y-1 pl-4 text-meta text-muted-foreground">
            <li>All existing local files</li>
            <li>Existing local tasks</li>
            <li>Private drafts, project notes and memory</li>
            <li>Private sessions and provider credentials</li>
          </ul>
        </div>
      </div>
      {children}
      <p className="text-meta text-muted-foreground">
        New members automatically get access to project-wide workers and their shared bot conversations. Other workers
        require separate access.
      </p>
    </>
  );
}
