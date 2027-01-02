import { ApiRequestError } from '@/lib/api/http';
import { FieldMessage } from '@/components/ui/field-feedback';
import { StateRow } from '@/features/shared/StateRow';
import { createCloudApi } from '@qlan-ro/mainframe-client-core/api/cloud';
import { renameProject } from '@/lib/api/projects';
import { getFileTree } from '@/lib/api/files';
import { emitSurfaceIntent } from '@/store/surface-intents';
import { refreshCloud } from '../../cloud/workspace';
import type { ProjectAccess } from '../../cloud/project-knowledge';
import { useFollowsShared } from '../shared-copy';
import { useProjectSettings } from '../project-settings-store';
import { InlineEdit } from './InlineEdit';
import { putDraft, saveDraft, useInlineDraft } from './inline-drafts';
import { Fragment, useEffect, useState } from 'react';
import { FolderPlusIcon, XIcon } from 'lucide-react';
import type { Project } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { useDirectoryPicker } from '@/features/files/use-directory-picker';
import { getProjectFolders, setProjectFolders } from '@/lib/api/projects';
import { reloadProjects } from '@/store/projects';
import { useDaemonPort } from '../../sessions/runtime/daemon-port-context';
import { SettingRow } from '../../settings/panes/shared/SettingRow';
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
    if (!paths) return;
    setBusy(true);
    setError('');
    try {
      setPaths(await setProjectFolders(port, projectId, next, paths));
      await reloadProjects(port);
    } catch (e) {
      if (e instanceof ApiRequestError && e.status === 409) reread((n) => n + 1);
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
  if (!paths.length) return null;
  return (
    <div>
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
        <StateRow state="loading" message="Loading folders…" onRetry={retry} testId="project-folders-loading-retry" />
      )}
      {paths && <FolderList paths={paths} busy={busy} change={change} />}
      {error && !paths && (
        <StateRow
          state="failed"
          message="Couldn’t load the folders"
          reason={error}
          onRetry={retry}
          testId="project-folders-retry"
        />
      )}
      {paths && <FieldMessage error={error} />}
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

function ProjectName(props: { projectId: string; name: string; save: (name: string) => Promise<void> }) {
  const { projectId, name, save } = props;
  const key = 'name:' + projectId;
  const draft = useInlineDraft(key);
  return (
    <InlineEdit
      label="Project name"
      testId="project-name"
      value={name}
      text={draft?.text ?? name}
      change={(text) => putDraft(key, text === name ? undefined : { text, base: name })}
      cancel={() => putDraft(key)}
      save={(text) => saveDraft(key, () => save(text))}
    />
  );
}

interface Props {
  project: Project;
  access: ProjectAccess | null;
  waiting: boolean;
}
export function ProjectFolders({ project, access, waiting }: Props) {
  const port = useDaemonPort();
  const follows = useFollowsShared(project.id);
  const editable = !waiting && (access ? access.project.role === 'owner' : !follows);
  const name = access?.project.name ?? project.name;
  async function save(next: string) {
    if (access) await createCloudApi(access.account.transport).renameProject(access.project.id, next);
    await renameProject(port, project.id, next);
    await reloadProjects(port);
    if (access) await refreshCloud();
  }
  return (
    <section aria-label="Name and folder" data-testid="project-folders" className="pb-2">
      <SettingRow label="Name" description="Shown in Mainframe. The folder keeps its name.">
        {editable ? (
          <ProjectName projectId={project.id} name={name} save={save} />
        ) : (
          <span className="wrap-anywhere">{name}</span>
        )}
      </SettingRow>
      {project.kind === 'named' ? (
        <div className="grid grid-cols-1 gap-3 pb-3">
          <LinkedFolders projectId={project.id} />
        </div>
      ) : (
        <SettingRow label="Folder" description={<FolderPath path={project.path} />} />
      )}
    </section>
  );
}

export function RuleFiles({ project }: Pick<Props, 'project'>) {
  const port = useDaemonPort();
  const [files, set] = useState<string[]>([]);
  const close = useProjectSettings((state) => state.close);
  useEffect(() => {
    let live = true;
    set([]);
    getFileTree(port, project.id)
      .then((rows) => {
        if (live)
          set(
            rows
              .filter((row) => row.type === 'file' && ['AGENTS.md', 'CLAUDE.md'].includes(row.name))
              .map((row) => row.name),
          );
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [project.id, project.path, port]);
  if (!files.length) return null;
  return (
    <div>
      {files.map((name) => (
        <SettingRow
          label={name}
          key={name}
          description="A file in the folder. Bots and your own sessions follow it too."
        >
          <Button
            size="xs"
            variant="outline"
            data-testid={'project-rule-' + name}
            onClick={() => {
              close();
              emitSurfaceIntent({ type: 'open-file', path: project.path + '/' + name, mode: 'permanent' });
            }}
          >
            Open
          </Button>
        </SettingRow>
      ))}
    </div>
  );
}
