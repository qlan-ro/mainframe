import type { ModelMenuProps } from './model-picker/picker-props';
import { TuningWarningDialog } from './TuningWarningDialog';
import { UnattendedConfirmDialog } from './UnattendedConfirmDialog';
import type { Tuning } from './use-config-menu';
import type { UnattendedGuard } from './use-unattended-confirm';

/** An open permissions slider takes the focus back from the Unattended question; else the control that asked. */
const permissionSlider = () =>
  document.querySelector<HTMLElement>('[data-testid="composer-permission-slider-track"]') ?? undefined;

interface Props {
  menu: ModelMenuProps;
  tuning: Tuning;
  unattended: UnattendedGuard;
  anchor: () => HTMLElement | undefined;
}

/** What a change of model or permissions may ask first. */
export function ConfigDialogs({ menu, tuning, unattended, anchor }: Props) {
  return (
    <>
      <TuningWarningDialog
        pending={menu.warning?.pending?.kind === 'feature' ? menu.warning.pending : null}
        contextTokens={tuning.contextTokens}
        suppressChecked={tuning.tuningWarning.suppressChecked}
        onSuppressChange={tuning.tuningWarning.setSuppressChecked}
        onConfirm={tuning.tuningWarning.confirm}
        onCancel={tuning.tuningWarning.cancel}
      />
      <UnattendedConfirmDialog
        confirm={unattended}
        returnFocus={() => (permissionSlider() ?? anchor())?.focus()}
        anchor={anchor}
      />
    </>
  );
}
