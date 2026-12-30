/** Opens the model or permissions menu of a message box for a command typed in it, and remembers to go back there. */
import { mfToast } from '@/lib/toast';
import { MODEL_LOCKED_HINT } from './model-report';

export type ConfigMenuName = 'model' | 'permissions';

const cameFromField = new WeakSet<Element>();

/** The one on screen: a narrow box has one chip for both. A bot's box has neither. */
export function configControl(card: Element | null, name: ConfigMenuName): HTMLElement | undefined {
  return [...(card?.querySelectorAll<HTMLElement>(`[data-${name}-control]`) ?? [])].find(
    (control) => getComputedStyle(control).display !== 'none',
  );
}

export function openConfigMenu(card: Element | null, name: ConfigMenuName): void {
  const control = configControl(card, name);
  if (!card || !control) return;
  if (control.ariaDisabled === 'true') {
    mfToast.info(MODEL_LOCKED_HINT);
    return;
  }
  cameFromField.add(card);
  control.click();
}

/** Once per menu opened from the field. */
export function takeReturnToField(card: Element | null): HTMLElement | null {
  if (!card || !cameFromField.delete(card)) return null;
  return card.querySelector<HTMLElement>('[data-mf-composer-input]');
}
