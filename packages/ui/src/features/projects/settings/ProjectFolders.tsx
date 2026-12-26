import { Fragment, useEffect, useState } from 'react';
import { FolderPlusIcon, XIcon } from 'lucide-react';
import type { Project } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { useDirectoryPicker } from '@/features/files/use-directory-picker';
import { getProjectFolders, setProjectFolders } from '@/lib/api/projects';
import { reloadProjects } from '@/store/projects';
import { useDaemonPort } from '../../sessions/runtime/daemon-port-context';
import { SettingRow } from '../../settings/panes/shared/SettingRow';
import { SettingsSection } from '../../settings/panes/shared/SettingsSection';
import { folderName } from '../folder-name';

function useFolders(projectId: string) {
  const port = useDaemonPort();
  const [paths, setPaths] = useState<string[]>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [reads, reread] = useState(0);
  useEffect(() => {
    let live = true;
    getProjectFolders(port, projectId).then(
      (saved) => live && setPaths(saved),
      () => live && setError('Couldn’t load the folders.'),
    );
    return () => {
      live = false;
    };
  }, [port, projectId, reads]);
  async function change(next: string[]) {
    setBusy(true);
    setError('');
    try {
      setPaths(await setProjectFolders(port, projectId, next));
      await reloadProjects(port);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Couldn’t change the folders.');
    }
    setBusy(false);
  }
  const retry = () => {
    setError('');
    reread((n) => n + 1);
  };
  return { paths, busy, error, change, retry };
}

/** Wraps after a slash, and inside a name only when that name alone is too long. */
function FolderPath({ path }: { path: string }) {
  return (
    <span className="font-mono wrap-anywhere">
      {path.split(/(?<=\/)/).map((part, index) => (
        <Fragment key={index}>
          {part}
          <wbr />
        </Fragment>
      ))}
    </span>
  );
}

function FolderRow({ path, testId, disabled, detach }: FolderRowProps) {
  return (
    <SettingRow label={folderName(path)} description={<FolderPath path={path} />}>
      {detach && (
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={`Detach ${path}`}
          data-testid={testId}
          disabled={disabled}
          className="text-muted-foreground opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100"
          onClick={detach}
        >
          <XIcon />
        </Button>
      )}
    </SettingRow>
  );
}

interface FolderRowProps {
  path: string;
  testId?: string;
  disabled?: boolean;
  detach?: () => void;
}

interface FolderListProps {
  paths: string[];
  busy: boolean;
  change: (paths: string[]) => Promise<void>;
}

function FolderList({ paths, busy, change }: FolderListProps) {
  if (!paths.length) return <p className="text-sm text-muted-foreground">No folders connected.</p>;
  return (
    <div className="divide-y divide-border">
      {paths.map((path, index) => (
        <FolderRow
          key={path}
          path={path}
          testId={`project-folder-remove-${index}`}
          disabled={busy}
          detach={() => void change(paths.filter((p) => p !== path))}
        />
      ))}
    </div>
  );
}

function LinkedFolders({ projectId }: { projectId: string }) {
  const { paths, busy, error, change, retry } = useFolders(projectId);
  const pick = useDirectoryPicker((s) => s.pickDirectory);
  async function add() {
    const path = await pick({
      mode: 'directory',
      scope: 'project:' + projectId,
      existing: paths,
      onMultiple: (added) => void change([...(paths ?? []), ...added]),
    });
    if (paths && path && !paths.includes(path)) await change([...paths, path]);
  }
  return (
    <>
      {!paths && !error && (
        <p role="status" className="text-sm text-muted-foreground">
          Loading folders…
        </p>
      )}
      {paths && <FolderList paths={paths} busy={busy} change={change} />}
      {error && (
        <p role="alert" className="flex items-center gap-2 text-sm text-fail">
          {error}
          {!paths && (
            <Button variant="outline" size="xs" data-testid="project-folders-retry" onClick={retry}>
              Retry
            </Button>
          )}
        </p>
      )}
      {paths && (
        <Button
          size="sm"
          variant="outline"
          className="self-start"
          disabled={busy}
          data-testid="project-folder-add"
          onClick={() => void add()}
        >
          <FolderPlusIcon />
          Add folder…
        </Button>
      )}
    </>
  );
}

export function ProjectFolders({ project }: { project: Project }) {
  const linked = project.kind === 'named';
  return (
    <SettingsSection
      title="Folders"
      testId="project-folders"
      description={
        linked
          ? 'Where new sessions in this project can work. Detaching a folder leaves its files in place.'
          : 'Sessions in this project work here. It was added from this folder, so the folder can’t change.'
      }
    >
      {linked ? <LinkedFolders projectId={project.id} /> : <FolderRow path={project.path} />}
    </SettingsSection>
  );
}
