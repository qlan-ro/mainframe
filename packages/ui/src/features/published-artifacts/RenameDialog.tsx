import { useState } from 'react';
import type { CloudArtifact } from '@qlan-ro/mainframe-client-core/api/cloud-artifacts';
import { Input } from '@/components/ui/input';
import type { ArtifactActions } from './ArtifactMenu';
import { Choice, folderOptions } from './Fields';
import { FormDialog } from './FormDialog';
import { useAction } from './requests';

interface Props extends Pick<ArtifactActions, 'api' | 'folders' | 'onChanged'> {
  artifact: CloudArtifact;
  onClose: () => void;
}

export function RenameDialog({ api, artifact, folders, onChanged, onClose }: Props) {
  const [title, setTitle] = useState(artifact.title);
  const [folder, setFolder] = useState(artifact.folderId ?? '');
  const action = useAction();
  const name = title.trim();
  const changed = name !== artifact.title || (folder || null) !== artifact.folderId;
  return (
    <FormDialog
      title="Rename or move"
      description="Links and version history stay the same."
      submit="Save"
      testId="artifact-rename"
      ready={!!name && changed}
      changed={changed}
      notice={`${artifact.title} wasn’t changed`}
      action={action}
      onClose={onClose}
      onSubmit={async () => {
        await api.update(artifact.id, { title: name, folderId: folder || null });
        onChanged();
      }}
    >
      <label className="flex flex-col gap-1.5">
        Title
        <Input data-testid="artifact-rename-title" value={title} onChange={(event) => setTitle(event.target.value)} />
      </label>
      <label className="flex flex-col gap-1.5">
        Folder
        <Choice
          label="Folder"
          testId="artifact-rename-folder"
          options={folderOptions(folders)}
          value={folder}
          onChange={setFolder}
          className="w-full"
        />
      </label>
    </FormDialog>
  );
}
