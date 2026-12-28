/** A saved webhook's address, secret and connection, as the automation's page and the editor show them. */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { mfToast } from '@/lib/toast';
import type { AutomationSummary, WebhookRegistration, WebhookTrigger } from '../../contract';
import { createFakeGateway } from '../../data/__tests__/fake-gateway';
import type { AutomationsGateway } from '../../data/gateway';
import { EMPTY_LIBRARY } from '../../data/library-cache';
import { resetAutomationsNav, useAutomationsNav } from '../../data/use-automations-nav';
import { useAutomationsStore } from '../../data/use-automations-store';
import { WebhookTriggerCard } from '../../editor/WebhookTriggerCard';

vi.mock('@/lib/toast', () => ({ mfToast: { error: vi.fn(), success: vi.fn() } }));

const TRIGGER: WebhookTrigger = { id: 't1', kind: 'webhook', hookId: 'hook-1' };
const REGISTRATION: WebhookRegistration = {
  hookId: 'hook-1',
  url: 'http://127.0.0.1:31415/api/automation-webhooks/hook-1',
  lastDeliveryAt: null,
};
/** Only the register answer carries the secret; the read type has no field for it. */
const WITH_SECRET = { ...REGISTRATION, secret: 'whsec_test' } as WebhookRegistration;

const stored = (...triggers: WebhookTrigger[]) =>
  ({ id: 'auto-1', name: 'Mine', definition: { triggers, steps: [] } }) as unknown as AutomationSummary;

function setup(
  gateway: Partial<AutomationsGateway>,
  saved = stored(TRIGGER),
  automationId: string | undefined = 'auto-1',
) {
  useAutomationsStore.setState({
    libraries: { all: { ...EMPTY_LIBRARY, definitions: [saved] } },
    gateway: createFakeGateway(gateway),
  });
  render(<WebhookTriggerCard trigger={TRIGGER} automationId={automationId} testId="trig" />);
}

const part = (name: string) => screen.findByTestId(`trig-webhook-${name}`);
const card = () => screen.getByTestId('trig-webhook');

const justSaved = (automationId: string) =>
  useAutomationsNav.getState().closeEditorToConnect(automationId, [TRIGGER.id]);

beforeEach(resetAutomationsNav);
afterEach(() => {
  vi.clearAllMocks();
  vi.useRealTimers();
});

it.each([
  ['a new automation', '', 'You get its address and secret when you create this automation.'],
  ['a trigger added since the last save', 'auto-1', 'You get its address and secret when you save this automation.'],
])('says when %s gets its address', (_name, automationId, text) => {
  setup({}, stored(), automationId);
  expect(card()).toHaveTextContent(text);
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});

it('connects a webhook that was just saved, and shows its address and secret with Copy', async () => {
  justSaved('auto-1');
  const writeText = vi.fn(async () => {});
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  const registerWebhook = vi.fn(async () => WITH_SECRET);
  setup({ registerWebhook });
  expect(card()).toHaveTextContent('Connecting the webhook…');

  // fireEvent, not userEvent: userEvent installs its own clipboard stub over this one.
  fireEvent.click(await part('url-copy'));
  fireEvent.click(await part('secret-copy'));
  await waitFor(() => expect(mfToast.success).toHaveBeenCalledTimes(2));
  expect(writeText.mock.calls).toEqual([[REGISTRATION.url], ['whsec_test']]);
  expect(vi.mocked(mfToast.success).mock.calls).toEqual([['Address copied'], ['Secret copied']]);
  expect(registerWebhook).toHaveBeenCalledExactlyOnceWith('auto-1', 't1');
});

it('keeps the secret out of both stores', async () => {
  justSaved('auto-1');
  setup({ registerWebhook: async () => WITH_SECRET });
  expect(await part('secret')).toHaveTextContent('whsec_test');
  for (const store of [useAutomationsNav, useAutomationsStore])
    expect(JSON.stringify(store.getState())).not.toContain('whsec_test');
});

it('says a webhook that failed to connect isn’t connected yet, and Try again connects it', async () => {
  justSaved('auto-1');
  const registerWebhook = vi
    .fn<AutomationsGateway['registerWebhook']>()
    .mockRejectedValueOnce(new Error('The daemon is busy.'))
    .mockResolvedValue(WITH_SECRET);
  setup({ registerWebhook });
  const retry = await part('retry');
  expect(card()).toHaveTextContent('This webhook isn’t connected yet.The daemon is busy.Try again');

  await userEvent.click(retry);
  expect(await part('secret')).toHaveTextContent('whsec_test');
  expect(registerWebhook).toHaveBeenCalledTimes(2);
});

it('asks the daemon about a webhook saved earlier, and never connects it by itself', async () => {
  justSaved('auto-2');
  const registerWebhook = vi.fn(async () => WITH_SECRET);
  setup({ registerWebhook, getAutomation: async () => stored(TRIGGER) });
  expect(await part('retry')).toBeEnabled();
  expect(card()).toHaveTextContent('This webhook isn’t connected yet.');
  expect(registerWebhook).not.toHaveBeenCalled();
});

it('hides the secret of a connected webhook until Show secret, and says so when that fails', async () => {
  const registerWebhook = vi
    .fn<AutomationsGateway['registerWebhook']>()
    .mockRejectedValueOnce(new Error('locked'))
    .mockResolvedValue(WITH_SECRET);
  setup({ registerWebhook, getAutomation: async () => stored({ ...TRIGGER, registration: REGISTRATION }) });
  expect(await part('url')).toHaveTextContent(REGISTRATION.url);
  expect(screen.queryByTestId('trig-webhook-secret')).not.toBeInTheDocument();

  await userEvent.click(await part('show-secret'));
  expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t show the secret. locked');
  expect(await part('url')).toBeInTheDocument();

  await userEvent.click(await part('show-secret'));
  expect(await part('secret')).toHaveTextContent('whsec_test');
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('offers Retry when the daemon cannot say, instead of calling the webhook unconnected', async () => {
  const getAutomation = vi
    .fn<AutomationsGateway['getAutomation']>()
    .mockRejectedValueOnce(new Error('down'))
    .mockResolvedValue(stored({ ...TRIGGER, registration: REGISTRATION }));
  setup({ getAutomation });
  expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t load the webhook · down');
  await userEvent.click(await part('retry'));
  expect(await part('url')).toBeInTheDocument();
});

it.each([
  ['relative to now', '2026-07-15T11:55:00Z', 'Last delivery 5m'],
  ['verbatim when its stamp is unreadable', 'whenever', 'Last delivery whenever'],
])('reports the last delivery %s', async (_name, lastDeliveryAt, text) => {
  vi.useFakeTimers({ now: new Date('2026-07-15T12:00:00Z'), toFake: ['Date'] });
  setup({ getAutomation: async () => stored({ ...TRIGGER, registration: { ...REGISTRATION, lastDeliveryAt } }) });
  expect(await part('delivery')).toHaveTextContent(text);
});
