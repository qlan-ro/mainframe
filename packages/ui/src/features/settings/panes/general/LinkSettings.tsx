import { useUiPrefs, type LinkTarget } from '@/store/ui-prefs';
import { PickerRow } from '../shared/PickerRow';

const TARGETS: { id: LinkTarget; label: string }[] = [
  { id: 'workspace', label: 'Workspace' },
  { id: 'browser', label: 'Browser' },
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
