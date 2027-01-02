declare const __RELEASE__: boolean;

/** Compiled in, so no option and no variable can turn a local build into a release or back. */
export const RELEASE: boolean = __RELEASE__;
