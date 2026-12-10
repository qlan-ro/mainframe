/**
 * Step bodies — notice-card testid coverage.
 *
 * The reachable/unreachable NoticeCards and the inline Retry action had no
 * data-testid, forcing text-based selectors (e2e-blocking wiring debt,
 * daemon-picker-report.md). The refusal notices carry theirs from birth: they
 * are the only feedback a user gets when the endpoint policy rejects a plain
 * http host (todo #305).
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { Step0Body } from '../pairing-steps';

// input-otp polls document.elementFromPoint from a timer; jsdom doesn't implement it.
document.elementFromPoint ??= () => null;

describe('Step0Body — notice card testids', () => {
  it('renders daemon-add-unreachable + daemon-add-retry when phase is unreachable', () => {
    const onVerify = vi.fn();
    render(<Step0Body url="https://example.com" phase="unreachable" onUrlChange={vi.fn()} onVerify={onVerify} />);
    expect(screen.getByTestId('daemon-add-unreachable')).toHaveTextContent("Couldn't reach this URL");

    const retry = screen.getByTestId('daemon-add-retry');
    fireEvent.click(retry);
    expect(onVerify).toHaveBeenCalledTimes(1);
  });
});

describe('refused endpoint — step 0', () => {
  const LAN_URL = 'http://192.168.1.10:31415';

  it('offers no Retry — the same URL can never pass', () => {
    render(<Step0Body url={LAN_URL} phase="refused" onUrlChange={vi.fn()} onVerify={vi.fn()} />);

    expect(screen.queryByTestId('daemon-add-retry')).toBeNull();
  });
});
