import { useState } from 'react';
import type {
  CloudArtifact,
  CloudArtifactFolder,
  CloudArtifactsApi,
} from '@qlan-ro/mainframe-client-core/api/cloud-artifacts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ActionError, Choice, FolderOptions } from './Fields';
import { useAction } from './requests';

type SettingsProps = {
  api: CloudArtifactsApi;
  artifact: CloudArtifact;
  folders: CloudArtifactFolder[];
  onChanged: () => void;
};

function ArtifactMetadata({ api, artifact, folders, onChanged }: SettingsProps) {
  const [title, setTitle] = useState(artifact.title);
  const [folder, setFolder] = useState(artifact.folderId ?? '');
  const action = useAction();
  function save() {
    void action.run(async () => {
      await api.update(artifact.id, { title: title.trim(), folderId: folder || null });
      onChanged();
    });
  }
  return (
    <section className="space-y-3">
      <label className="block space-y-1">
        <span>Title</span>
        <Input
          data-testid="published-settings-title"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
        />
      </label>
      <label className="flex flex-wrap items-center gap-2">
        Folder
        <Choice
          value={folder}
          data-testid="published-settings-folder"
          onChange={(event) => setFolder(event.target.value)}
        >
          <FolderOptions folders={folders} />
        </Choice>
      </label>
      <Button
        size="sm"
        data-testid="published-settings-save"
        disabled={
          action.busy || !title.trim() || (title.trim() === artifact.title && (folder || null) === artifact.folderId)
        }
        onClick={save}
      >
        Save changes
      </Button>
      <ActionError error={action.error} />
    </section>
  );
}

export function ArtifactSettings(props: SettingsProps) {
  const { api, artifact, onChanged } = props;
  const action = useAction();
  function toggleArchive() {
    void action.run(async () => {
      await api.update(artifact.id, { archived: !artifact.archived });
      onChanged();
    });
  }
  return (
    <div className="space-y-4">
      <ArtifactMetadata {...props} />
      <Button
        size="sm"
        variant="outline"
        data-testid="published-archive"
        disabled={action.busy}
        onClick={toggleArchive}
      >
        {artifact.archived ? 'Unarchive' : 'Archive'}
      </Button>
      <ActionError error={action.error} />
    </div>
  );
}
