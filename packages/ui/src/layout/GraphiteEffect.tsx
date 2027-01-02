import { useEffect } from 'react';
import { isMacPlatform } from '@/features/shortcuts/platform';
import { getHost } from '@/lib/host';
import { UI_SCALE_FACTORS, useTheme } from '@/store/theme';

export const supportsGraphite = () => !!getHost().setSidebarMaterial && isMacPlatform();

export function GraphiteEffect() {
  const graphite = useTheme((s) => s.graphite);
  const zoom = useTheme((s) => UI_SCALE_FACTORS[s.uiScale]);
  useEffect(() => {
    if (!graphite || !supportsGraphite()) return;
    const column = document.querySelector<HTMLElement>('[data-window-sidebar]');
    if (!column) return;
    const reduced = window.matchMedia('(prefers-reduced-transparency: reduce)');
    let revision = 0;
    async function apply(width: number) {
      const current = ++revision;
      const root = document.documentElement;
      if (!width) delete root.dataset.graphite;
      try {
        await getHost().setSidebarMaterial?.(width, root.classList.contains('dark'));
        if (current === revision && width) root.dataset.graphite = '';
      } catch {
        if (current === revision) delete root.dataset.graphite;
      }
    }
    const sync = () => void apply(reduced.matches ? 0 : column.getBoundingClientRect().width * zoom);
    const observer = new ResizeObserver(sync);
    observer.observe(column);
    reduced.addEventListener('change', sync);
    sync();
    return () => {
      observer.disconnect();
      reduced.removeEventListener('change', sync);
      void apply(0);
    };
  }, [graphite, zoom]);
  return null;
}
