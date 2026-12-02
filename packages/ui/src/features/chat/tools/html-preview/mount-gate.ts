/**
 * Whether this client may run an `html_render` page at all (todo #437).
 *
 * Only where the isolated renderer exists: the desktop app on macOS
 * (`html_preview_supported`). Web and mobile clients, and the desktop app on
 * other platforms, show the reference with a note and never mount the page.
 * Where it exists, a page still mounts only after the isolation probe passes
 * in that renderer (`isolation-probe.ts`).
 */
import { useEffect, useState } from 'react';
import { htmlPreviewSupported } from '@/lib/tauri/html-preview';

export type RendererAvailability = 'checking' | 'available' | 'unavailable';

export function usePreviewRenderer(): RendererAvailability {
  const [availability, setAvailability] = useState<RendererAvailability>('checking');
  useEffect(() => {
    let live = true;
    void htmlPreviewSupported().then((supported) => {
      if (live) setAvailability(supported ? 'available' : 'unavailable');
    });
    return () => {
      live = false;
    };
  }, []);
  return availability;
}
