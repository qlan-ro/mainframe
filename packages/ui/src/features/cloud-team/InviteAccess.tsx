import type { ReactNode } from 'react';
import { EyeIcon, LockIcon } from 'lucide-react';

interface InviteAccessProps {
  first: boolean;
  project: { name: string };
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
            What members can see
          </h3>
          <ul className="list-disc space-y-1 pl-4 text-meta text-muted-foreground">
            <li>Project name: {project.name}</li>
            <li>Members, shared tasks and comments</li>
            <li>Published artifacts, bot templates, project instructions and project knowledge</li>
            <li>Sessions shared with the whole project</li>
          </ul>
        </div>
        <div className="rounded-lg border border-border p-3" data-testid="cloud-team-preview-local">
          <h3 className="mb-2 flex items-center gap-1.5 text-sm font-medium">
            <LockIcon className="size-3.5 text-muted-foreground" aria-hidden="true" />
            What stays private
          </h3>
          <ul className="list-disc space-y-1 pl-4 text-meta text-muted-foreground">
            <li>Your folders and files</li>
            <li>{first ? 'The tasks you already have' : 'Your private tasks'}</li>
            <li>Your drafts, your own notes and memory</li>
            <li>Private sessions and provider credentials</li>
          </ul>
        </div>
      </div>
      {children}
      <p className="text-meta text-muted-foreground">
        {first
          ? `${project.name} moves to Mainframe Cloud, which keeps its members and shared work. Your folders and files stay where they are. You can’t move it back later.`
          : 'New members can use the workers you opened to everyone in the project, and read the shared bot conversations on them. You give access to any other worker yourself.'}
      </p>
    </>
  );
}
