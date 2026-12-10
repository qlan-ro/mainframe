import { describe, it, expect, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { FakeHostBridge } from '../fake-adapter';
import { getHost, resetHostForTesting, HostProvider, useHost } from '../index';

afterEach(() => {
  resetHostForTesting();
});

describe('getHost — singleton in browser/dev mode', () => {
  it('returns a FakeHostBridge when not under Tauri', () => {
    expect(getHost()).toBeInstanceOf(FakeHostBridge);
  });

  it('returns the same instance across calls', () => {
    expect(getHost()).toBe(getHost());
  });
});

describe('useHost — reads the provided host', () => {
  it('falls back to getHost() when no host prop is given', () => {
    function Probe() {
      const host = useHost();
      return <span data-testid="is-fake">{String(host instanceof FakeHostBridge)}</span>;
    }
    render(
      <HostProvider>
        <Probe />
      </HostProvider>,
    );
    expect(screen.getByTestId('is-fake').textContent).toBe('true');
  });
});
