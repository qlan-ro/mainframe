/**
 * A web page inside the interface. It fills the nearest positioned element. Each shell draws it in its own way,
 * and callers see nothing of that: a new shell gets its own version of this component.
 */
import { ElectronPageView } from './electron/ElectronPageView';
import { isElectronRuntime } from './electron/runtime';
import { TauriPageView } from './tauri/page-view/TauriPageView';

export type { PageViewProps } from './page-view-props';

export const PageView = isElectronRuntime() ? ElectronPageView : TauriPageView;
