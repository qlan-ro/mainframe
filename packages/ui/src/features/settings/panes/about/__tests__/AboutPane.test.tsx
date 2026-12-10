import { expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { HostProvider } from '@/lib/host';
import { FakeHostBridge } from '@/lib/host/fake-adapter';
import { AboutPane } from '../AboutPane';

it('shows the version and author the host reports', async () => {
  const getInfo = { version: '0.22.2', author: 'qlan.ro', homedir: '/Users/x' };
  render(
    <HostProvider host={new FakeHostBridge({ app: { getInfo } })}>
      <AboutPane />
    </HostProvider>,
  );
  expect(await screen.findByText('0.22.2')).toHaveAttribute('data-testid', 'settings-about-version');
  expect(screen.getByTestId('settings-about-author')).toHaveTextContent('qlan.ro');
});
