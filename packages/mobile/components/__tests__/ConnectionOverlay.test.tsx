import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import React from 'react';

const { daemonOverlaysMock } = vi.hoisted(() => ({
  daemonOverlaysMock: vi.fn(() => React.createElement('div', { 'data-testid': 'daemon-overlays-stub' })),
}));

vi.mock('../daemon/DaemonOverlays', () => ({ DaemonOverlays: daemonOverlaysMock }));

import { ConnectionOverlay } from '../ConnectionOverlay';

describe('ConnectionOverlay', () => {
  it('is a thin wrapper that renders DaemonOverlays', () => {
    const { getByTestId } = render(<ConnectionOverlay />);
    expect(getByTestId('daemon-overlays-stub')).not.toBeNull();
    expect(daemonOverlaysMock).toHaveBeenCalledTimes(1);
  });
});
