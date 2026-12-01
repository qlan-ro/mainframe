/**
 * Whether this build may run an `html_render` page at all (todo #437).
 *
 * Off in every shipped build. A sandboxed `srcdoc` frame cannot stop its own
 * navigation, and whether the webview keeps its native IPC out of the frame
 * has not been verified in the shipped app. Until both are enforced and
 * checked there (docs/guides/html-render-isolation-check.md), the row shows
 * the reference and never mounts the page. The packaged QA build made to run
 * that check sets `VITE_HTML_PREVIEW_MOUNT=1`; any other build carrying it
 * fails (`mount-policy.ts`, enforced in `vite.config.ts`), and the runtime
 * probe must still pass.
 */
export function previewMountEnabled(): boolean {
  return (import.meta.env as Record<string, string | undefined>).VITE_HTML_PREVIEW_MOUNT === '1';
}
