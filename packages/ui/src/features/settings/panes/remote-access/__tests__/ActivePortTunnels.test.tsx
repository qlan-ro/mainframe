import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { DaemonEvent } from '@qlan-ro/mainframe-types';
import { TooltipProvider } from '@/components/ui/tooltip';
import { applyPortTunnelEvent, resetPortTunnels } from '@/store/port-tunnels';
import { ActivePortTunnelsSection } from '../ActivePortTunnelsSection';

const stopPortTunnel = vi.hoisted(() => vi.fn(() => Promise.resolve()));
vi.mock('@/lib/api/tunnel-ports', () => ({ stopPortTunnel }));

beforeEach(resetPortTunnels);

it('lists the active port tunnels, and drops one only when the daemon says it stopped', () => {
  render(<ActivePortTunnelsSection port={31415} />, { wrapper: TooltipProvider });
  const emit = (event: object) => act(() => applyPortTunnelEvent({ type: 'tunnel:status', ...event } as DaemonEvent));
  const section = () => screen.queryByTestId('settings-remote-access-port-tunnels-section')?.textContent;
  emit({ state: 'ready', label: 'daemon', url: 'https://daemon.example' });
  emit({ state: 'ready', label: 'preview:web', url: 'https://preview.example' });
  expect(section()).toBeUndefined();

  emit({ state: 'starting', label: 'port:5173' });
  expect(section()).toBe('Active port tunnelsPort 5173Starting…');
  emit({ state: 'ready', label: 'port:5173', url: 'https://a.trycloudflare.com' });
  emit({ state: 'ready', label: 'port:8080', url: 'https://b.trycloudflare.com' });
  const both = 'Active port tunnelsPort 5173https://a.trycloudflare.comPort 8080https://b.trycloudflare.com';
  expect(section()).toBe(both);

  fireEvent.click(screen.getByTestId('remote-access-port-tunnel-stop-5173'));
  expect(stopPortTunnel).toHaveBeenCalledExactlyOnceWith(31415, 5173);
  expect(section()).toBe(both);
  emit({ state: 'stopped', label: 'port:5173' });
  expect(section()).toBe('Active port tunnelsPort 8080https://b.trycloudflare.com');
});
