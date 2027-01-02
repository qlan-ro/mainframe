import { act, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { RowBlocks } from '../RowBlocks';
import { SidebarScrollRegion } from '../SidebarScrollRegion';

afterEach(() => {
  vi.unstubAllGlobals();
});

it('loads nearby sidebar blocks and keeps an expanded row when its block scrolls away', () => {
  const blocks: { root: IntersectionObserverInit['root']; margin?: string; scroll: (near: boolean) => void }[] = [];
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(
        private notify: (entries: { isIntersecting: boolean }[]) => void,
        private options: IntersectionObserverInit,
      ) {}
      observe() {
        blocks.push({
          root: this.options.root,
          margin: this.options.rootMargin,
          scroll: (near) => act(() => this.notify([{ isIntersecting: near }])),
        });
      }
      disconnect() {}
    },
  );
  render(
    <SidebarScrollRegion>
      <RowBlocks
        rows={Array.from({ length: 96 }, (_, i) => i)}
        keep={(row) => row === 90}
        renderRow={(row) => <div key={row}>File {row}</div>}
      />
    </SidebarScrollRegion>,
  );
  const first = blocks[0]!;
  const next = blocks[1]!;
  expect(first.root).toBe(screen.getByTestId('sidebar-scroll'));
  expect(parseFloat(first.margin!)).toBeGreaterThan(0);
  expect(screen.queryByText('File 40')).toBeNull();
  first.scroll(false);
  next.scroll(true);
  expect(screen.queryByText('File 0')).toBeNull();
  expect(screen.getByText('File 40')).toBeInTheDocument();
  next.scroll(false);
  blocks[2]!.scroll(false);
  expect(screen.queryByText('File 40')).toBeNull();
  expect(screen.getByText('File 90')).toBeInTheDocument();
});
