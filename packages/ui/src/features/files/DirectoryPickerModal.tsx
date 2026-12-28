import { FilePicker } from './directory-picker/FilePicker';
import { FolderPicker } from './directory-picker/FolderPicker';
import { useDirectoryPicker } from './use-directory-picker';

export function DirectoryPickerModal() {
  const pending = useDirectoryPicker((s) => s.pending);
  const serial = useDirectoryPicker((s) => s.serial);
  if (!pending) return null;
  const Picker = pending.mode === 'file' ? FilePicker : FolderPicker;
  return <Picker key={serial} pending={pending} />;
}
