import type { SkillsCliScope } from '@qlan-ro/mainframe-types';
import { requestConfirm } from '@/lib/confirm-bridge';
import type { SkillRow } from './skill-rows';

const COPY: Record<SkillsCliScope, string> = { project: 'in this project', global: 'for all projects' };

/** A skill with a source can be installed again, so only one without a source asks. */
export async function confirmUninstall(
  { key, name, source, scopes }: SkillRow,
  scope: SkillsCliScope,
  anchor: HTMLElement | null,
  remove: () => Promise<boolean>,
) {
  if (source) return remove();
  const other = scopes.find((s) => s !== scope);
  const stays = other ? ` The copy ${COPY[other]} stays.` : '';
  return requestConfirm({
    anchor,
    pendingLabel: 'Uninstalling…',
    action: remove,
    title: `Uninstall skill ${COPY[scope]}?`,
    name,
    body: `Its files are deleted for good. It has no source, so it can’t be installed again.${stays}`,
    confirmLabel: 'Uninstall skill',
    destructive: true,
    testid: `skills-uninstall-confirm-${key}`,
  });
}
