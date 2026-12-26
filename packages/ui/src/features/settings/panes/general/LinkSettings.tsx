import { useUiPrefs, type LinkTarget } from '@/store/ui-prefs';
import { PickerRow } from '../shared/PickerRow';

const TARGETS: { id: LinkTarget; label: string; description: string }[] = [
  { id: 'workspace', label: 'Workspace', description: 'Web links in a reply open beside the chat.' },
  { id: 'browser', label: 'Browser', description: 'Web links in a reply open in your own browser.' },
];

/** Where a URL in a reply opens (T1d). */
export function LinkSettings() {
  const openLinksIn = useUiPrefs((s) => s.openLinksIn);
  const setOpenLinksIn = useUiPrefs((s) => s.setOpenLinksIn);
  return (
    <PickerRow
      label="Open links in"
      description="Where a web link in a reply opens."
      options={TARGETS}
      current={openLinksIn}
      prefix="settings-links-open-in"
      onSelect={setOpenLinksIn}
    />
  );
}
