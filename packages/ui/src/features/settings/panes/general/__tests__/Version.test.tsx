import { expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { HostProvider } from '@/lib/host';
import { FakeHostBridge } from '@/lib/host/fake-adapter';
import { GeneralPane } from '../GeneralPane';

it('shows the version the host reports', async () => {
  const getInfo = { version: '0.22.2', author: 'qlan.ro', homedir: '/Users/x' };
  render(
    <HostProvider host={new FakeHostBridge({ app: { getInfo } })}>
      <GeneralPane port={31534} />
    </HostProvider>,
  );
  expect(await screen.findByText('0.22.2')).toBeVisible();
  expect(screen.queryByText('qlan.ro')).toBeNull();
});
