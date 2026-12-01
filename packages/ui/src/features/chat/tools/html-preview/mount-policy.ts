/**
 * Which builds may carry the `html_render` mount opt-in (todo #437). Shared by
 * the Vite build (`vite.config.ts`) and the tests; no runtime import.
 *
 * Only the packaged QA build sets `VITE_HTML_PREVIEW_MOUNT=1`, and it is a
 * Tauri debug build (`tauri build --debug`, so `TAURI_ENV_DEBUG=true`). A
 * release build, or any other build, that carries the opt-in fails instead of
 * shipping a renderer whose isolation the shipped webview has not passed.
 */
export interface PreviewMountBuildEnv {
  VITE_HTML_PREVIEW_MOUNT?: string;
  TAURI_ENV_DEBUG?: string;
}

export function assertPreviewMountAllowedInBuild(env: PreviewMountBuildEnv): void {
  if (env.VITE_HTML_PREVIEW_MOUNT !== '1') return;
  if (env.TAURI_ENV_DEBUG === 'true') return;
  throw new Error(
    'VITE_HTML_PREVIEW_MOUNT=1 is only allowed in the packaged QA build (tauri build --debug); ' +
      'see docs/guides/html-render-isolation-check.md',
  );
}
