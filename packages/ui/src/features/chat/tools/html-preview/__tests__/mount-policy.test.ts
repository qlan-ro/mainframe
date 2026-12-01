import { describe, expect, it } from 'vitest';
import { assertPreviewMountAllowedInBuild } from '../mount-policy';

describe('html_render mount opt-in at build time', () => {
  it('lets a build without the opt-in through, release or not', () => {
    expect(() => assertPreviewMountAllowedInBuild({})).not.toThrow();
    expect(() => assertPreviewMountAllowedInBuild({ VITE_HTML_PREVIEW_MOUNT: '' })).not.toThrow();
    expect(() =>
      assertPreviewMountAllowedInBuild({ VITE_HTML_PREVIEW_MOUNT: '0', TAURI_ENV_DEBUG: 'false' }),
    ).not.toThrow();
  });

  it('lets the debug-profile packaged QA build carry the opt-in', () => {
    expect(() =>
      assertPreviewMountAllowedInBuild({ VITE_HTML_PREVIEW_MOUNT: '1', TAURI_ENV_DEBUG: 'true' }),
    ).not.toThrow();
  });

  it('rejects the opt-in in a release build, a plain UI build and an unknown debug value', () => {
    for (const env of [
      { VITE_HTML_PREVIEW_MOUNT: '1' },
      { VITE_HTML_PREVIEW_MOUNT: '1', TAURI_ENV_DEBUG: 'false' },
      { VITE_HTML_PREVIEW_MOUNT: '1', TAURI_ENV_DEBUG: '1' },
    ]) {
      expect(() => assertPreviewMountAllowedInBuild(env)).toThrow(/VITE_HTML_PREVIEW_MOUNT=1/);
    }
  });
});
