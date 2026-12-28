import { HOME_PATH, usePickerTree } from '@/components/overlays/directory-picker/use-picker-tree';
import { FadeLabel } from '@/components/ui/fade-label';
import { useDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { useDirectoryPicker, type PickRequest } from '../use-directory-picker';
import { PathCrumbInput } from './PathCrumbInput';
import { PickerFrame } from './PickerFrame';
import { PickerStates } from './PickerStates';
import { FlatTreeView } from './PickerTree';

export function FilePicker({ pending }: { pending: PickRequest }) {
  const resolve = useDirectoryPicker((s) => s.resolve);
  const picker = usePickerTree(useDaemonPort(), pending);
  const { tree, rootPath, selectedPath, selectedType, rootError, loading, navigate } = picker;
  const file = selectedType === 'file' ? selectedPath : null;
  const shown = selectedPath ?? rootPath;
  return (
    <PickerFrame
      title="Select file"
      action="Select"
      missing={file ? undefined : 'Choose a file first'}
      confirm={() => file && resolve(file)}
      cancel={() => resolve(null)}
      dismiss={() => resolve(null)}
      footer={
        <FadeLabel
          fadeStart
          data-testid="directory-picker-selected-path"
          className="font-mono text-xs text-muted-foreground"
        >
          {shown}
        </FadeLabel>
      }
    >
      <PathCrumbInput value={rootPath} onNavigate={navigate} />
      <div className="h-72 min-h-0 overflow-y-auto">
        {tree.rootPaths.length === 0 && (
          <PickerStates
            error={rootError}
            loading={loading}
            empty="This folder is empty"
            retry={() => navigate(rootPath || HOME_PATH)}
          />
        )}
        {tree.rootPaths.length > 0 && (
          <FlatTreeView
            tree={tree}
            selectedPath={selectedPath}
            emptyLabel="Empty"
            onSelect={picker.select}
            onToggle={picker.toggle}
            onRetry={picker.retry}
          />
        )}
      </div>
    </PickerFrame>
  );
}
