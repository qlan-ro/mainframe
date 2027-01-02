import { vi } from 'vitest';
import { fireEvent } from '@testing-library/react';
import type { ArtifactPreviewPermissions, ArtifactPreviewTarget } from '@qlan-ro/mainframe-types';
import type { ArtifactPreviewsApi } from '@/lib/api/artifact-previews';

const NOTHING = { network: false, savedData: false, actions: false };

/** A worker that keeps permissions and saved data per version, as the real one does. */
export function previewWorker() {
  const permissions = new Map<string, ArtifactPreviewPermissions>();
  const saved: Record<string, string | null>[] = [];
  const opened: { target: ArtifactPreviewTarget; path?: string; bundled: boolean }[] = [];
  const key = (target: ArtifactPreviewTarget) => JSON.stringify(target);
  const of = (target: ArtifactPreviewTarget) => permissions.get(key(target)) ?? NOTHING;
  const api: ArtifactPreviewsApi = {
    getPreviewPermissions: async (target) => of(target),
    setPreviewPermissions: async (target, allow) => {
      permissions.set(key(target), allow);
      return allow;
    },
    savePreviewData: async (target, data) => {
      if (!of(target).savedData) throw new Error('This version may not save data.');
      saved.push(data);
    },
    openPreview: async (target, input) => {
      opened.push({ target, path: input?.path, bundled: !!input?.bundle });
      const allowed = of(target);
      return {
        permissions: allowed,
        sandbox: allowed.actions ? 'allow-scripts allow-downloads' : 'allow-scripts',
        src: `about:blank#${opened.length}`,
      };
    },
  };
  return { api, saved, opened, permissionsOf: of };
}

/** Posts `data` as if the page inside `frame` had saved it. */
export function pageSaves(frame: HTMLElement, data: Record<string, string>) {
  const { contentWindow } = frame as HTMLIFrameElement;
  fireEvent(
    window,
    new MessageEvent('message', { source: contentWindow, data: { type: 'mainframe-preview-data', data } }),
  );
}

export function saveOnClose(frame: HTMLIFrameElement, last?: Record<string, string>) {
  const source = frame.contentWindow!;
  fireEvent(window, new MessageEvent('message', { source, data: { type: 'mainframe-preview-ready' } }));
  vi.spyOn(source, 'postMessage').mockImplementation((message) => {
    if (message !== 'mainframe-preview-close') return;
    if (last)
      fireEvent(window, new MessageEvent('message', { source, data: { type: 'mainframe-preview-data', data: last } }));
    last = undefined;
    fireEvent(window, new MessageEvent('message', { source, data: { type: 'mainframe-preview-closed' } }));
  });
}
