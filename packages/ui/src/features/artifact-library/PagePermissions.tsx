import { useId } from 'react';
import type { ArtifactPreviewPermissions } from '@qlan-ro/mainframe-types';
import { Checkbox } from '@/components/ui/checkbox';

const PERMISSIONS: { id: keyof ArtifactPreviewPermissions; label: string; detail: string }[] = [
  {
    id: 'network',
    label: 'Network',
    detail:
      'It can load from sites on the internet and send them what you enter here. Off blocks that, but no browser can promise that a running page stays offline.',
  },
  {
    id: 'savedData',
    label: 'Saved data',
    detail: 'It remembers what you do on it for next time. Turning this off erases what it saved.',
  },
  {
    id: 'actions',
    label: 'Forms, dialogs and downloads',
    detail: 'Its forms work, and it can open dialogs and download files. It still can’t do anything in Mainframe.',
  },
];

interface Props {
  allowed: ArtifactPreviewPermissions;
  /** Which version the choices are for, as part of a sentence. */
  scope: string;
  disabled: boolean;
  problem: string;
  onAllow: (allowed: ArtifactPreviewPermissions) => void;
}

/** What one version of an interactive page may do. Everything starts off. */
export function PagePermissions({ allowed, scope, disabled, problem, onAllow }: Props) {
  const id = useId();
  return (
    <section
      aria-label="What this page may do"
      data-testid="artifact-permissions"
      className="max-h-2/5 shrink-0 space-y-2 overflow-auto border-t border-border px-4 py-3 text-sm"
    >
      <div>
        <h3 className="text-label font-medium text-muted-foreground">What this page may do</h3>
        <p className="text-meta text-muted-foreground">
          Only for you, only for {scope}. Changing one restarts the page.
        </p>
      </div>
      <div className="grid gap-x-6 gap-y-2 @2xl/artifact:grid-cols-3">
        {PERMISSIONS.map((permission) => (
          <label key={permission.id} className="flex items-start gap-2">
            <Checkbox
              className="mt-0.5"
              data-testid={`artifact-permission-${permission.id}`}
              aria-labelledby={`${id}-${permission.id}`}
              aria-describedby={`${id}-${permission.id}-detail`}
              checked={allowed[permission.id]}
              disabled={disabled}
              onCheckedChange={(on) => onAllow({ ...allowed, [permission.id]: on === true })}
            />
            <span className="min-w-0">
              <span id={`${id}-${permission.id}`}>{permission.label}</span>
              <span id={`${id}-${permission.id}-detail`} className="block text-meta text-muted-foreground">
                {permission.detail}
              </span>
            </span>
          </label>
        ))}
      </div>
      {problem && (
        <p role="alert" className="text-fail">
          {problem}
        </p>
      )}
    </section>
  );
}
