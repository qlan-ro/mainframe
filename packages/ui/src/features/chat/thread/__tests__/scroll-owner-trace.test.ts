// @vitest-environment jsdom
import { fireEvent } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { HostBridge } from '@qlan-ro/mainframe-types';
import { filterCommands, getPaletteCommands } from '@/features/palette/palette-commands';
import { resetHostForTesting, setHostForTesting } from '@/lib/host';
import { createOwnerState } from '../scroll-owner-state';
import { setTraceEnabled, startTrace } from '../scroll-owner-trace';

it('limits automatic dumps to one per five seconds and saves on demand during cooldown', () => {
  const log = vi.fn();
  const clock = vi.spyOn(performance, 'now').mockReturnValue(100);
  const viewport = document.createElement('div');
  viewport.tabIndex = -1;
  document.body.append(viewport);
  setHostForTesting({ log } as unknown as HostBridge);
  setTraceEnabled(true);
  const trace = startTrace(viewport, createOwnerState(true, false))!;
  try {
    trace.note('release:scroll');
    clock.mockReturnValue(5099);
    trace.note('release:scroll');
    expect(log).toHaveBeenCalledTimes(1);
    viewport.focus();
    fireEvent.keyDown(viewport, { key: 'Enter' });
    fireEvent.keyDown(viewport, { key: 'a' });
    const [command] = filterCommands(getPaletteCommands(), 'save scroll trace');
    command!.run();
    expect(log).toHaveBeenCalledTimes(2);
    const data = log.mock.calls[1]![3];
    expect(data.reason).toBe('manual');
    expect(data.entries).toEqual(
      expect.arrayContaining([
        expect.arrayContaining(['focus', 'div']),
        expect.arrayContaining(['key', 'Enter']),
        expect.arrayContaining(['key', 'other']),
      ]),
    );
    expect(data.entries.flat()).not.toContain('a');
    clock.mockReturnValue(5100);
    trace.note('release:scroll');
    expect(log).toHaveBeenCalledTimes(3);
  } finally {
    trace.stop();
    viewport.remove();
    clock.mockRestore();
    setTraceEnabled(false);
    resetHostForTesting();
  }
});
