import { sep } from 'node:path';

declare const __RELEASE__: boolean;

/** Compiled in, so no option and no variable can turn a local build into a release or back. */
export const RELEASE: boolean = __RELEASE__;

/** Whether this code runs from an app's archive. `app.isPackaged` only looks at the name of the program. */
export const PACKED = import.meta.dirname.split(sep).some((folder) => folder.endsWith('.asar'));
