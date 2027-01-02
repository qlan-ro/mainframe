import { useState } from 'react';
import type { CloudArtifactsApi } from '@qlan-ro/mainframe-client-core/api/cloud-artifacts';
import { Input } from '@/components/ui/input';
import { FormDialog } from './FormDialog';
import { useAction } from './requests';

interface Props {
  api: CloudArtifactsApi;
  onChanged: () => void;
  onClose: () => void;
}

export function FolderDialog({ api, onChanged, onClose }: Props) {
  const [name, setName] = useState('');
  return (
    <FormDialog
      title="New folder"
      description="Everyone in this project can see it."
      submit="Create folder"
      testId="published-folder"
      ready={!!name.trim()}
      changed={!!name.trim()}
      notice="The folder wasn’t created"
      action={useAction()}
      onClose={onClose}
      onSubmit={async () => {
        await api.createFolder(name.trim());
        onChanged();
      }}
    >
      <label className="flex flex-col gap-1.5">
        Name
        <Input data-testid="published-folder-name" value={name} onChange={(event) => setName(event.target.value)} />
      </label>
    </FormDialog>
  );
}
