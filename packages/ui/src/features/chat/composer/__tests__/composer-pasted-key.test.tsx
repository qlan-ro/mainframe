/** A pasted key stays out of the message until the person says otherwise. The key is made up. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Harness } from './composer-field-harness';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { connect, FakeWorker } from '@/features/credentials/__tests__/fake-worker';
import { useHeldKeys } from '@/features/credentials/pasted-key/held-keys';
import { requestEnded } from '@/features/credentials/requests';
import { resetHostForTesting } from '@/lib/host';
import { FIELD_MODES, fieldText, findField, setFieldMode, typeInto } from './composer-field-driver';

const KEY = ['sk_', 'live_', 'q7Rk2Vw9Zt4Lm8Xc1Bn6Hs3J'].join('');

const paste = (field: HTMLElement, text: string) =>
  fireEvent.paste(field, { clipboardData: { files: [], types: ['text/plain'], getData: () => text } });

let worker: FakeWorker;
let app: ReturnType<typeof connect>;
beforeEach(() => {
  worker = new FakeWorker();
  app = connect(worker);
  useHeldKeys.setState({ byThread: {} });
});
afterEach(() => {
  setFieldMode('textarea');
  vi.unstubAllGlobals();
  resetHostForTesting();
});

async function held(typed = 'The key is ') {
  render(<Harness />);
  const field = await findField();
  typeInto(field, typed);
  paste(field, KEY);
  await screen.findByTestId('composer-pasted-key');
  return field;
}

describe.each(FIELD_MODES)('%s', (mode) => {
  beforeEach(() => setFieldMode(mode));

  it('saves it as a credential, whose name takes its place once that is approved', async () => {
    const field = await held();
    expect(fieldText(field)).toBe('The key is ');

    fireEvent.click(screen.getByTestId('composer-pasted-key-save'));
    fireEvent.change(await screen.findByTestId('credentials-name'), { target: { value: 'Postbox' } });
    fireEvent.change(screen.getByTestId('credentials-hosts'), { target: { value: 'api.postbox.example' } });
    fireEvent.click(screen.getByTestId('credentials-form-submit'));
    await waitFor(() => expect(app.open).toHaveBeenCalled());
    const requestId = app.open.mock.calls[0]![1];
    expect(fieldText(field)).toBe('The key is ');

    act(() => requestEnded({ workerId: 'local', requestId, outcome: 'approved' }));
    await waitFor(() => expect(fieldText(field)).toBe('The key is @key:Postbox '));
    expect(screen.queryByTestId('composer-pasted-key')).toBeNull();
    expect(JSON.stringify([worker.calls, { ...localStorage }, useHeldKeys.getState()])).not.toContain(KEY);
  });

  it('goes in where the caret is with Paste anyway', async () => {
    const field = await held();
    fireEvent.click(screen.getByTestId('composer-pasted-key-paste'));
    await waitFor(() => expect(fieldText(field)).toBe(`The key is ${KEY}`));
    expect(screen.queryByTestId('composer-pasted-key')).toBeNull();
  });
});

it('offers to save it again after the request was declined', async () => {
  await held();
  fireEvent.click(screen.getByTestId('composer-pasted-key-save'));
  fireEvent.change(await screen.findByTestId('credentials-name'), { target: { value: 'Postbox' } });
  fireEvent.change(screen.getByTestId('credentials-hosts'), { target: { value: 'api.postbox.example' } });
  fireEvent.click(screen.getByTestId('credentials-form-submit'));
  await screen.findByTestId('composer-pasted-key-review');

  act(() => requestEnded({ workerId: 'local', requestId: app.open.mock.calls[0]![1], outcome: 'declined' }));
  await screen.findByTestId('composer-pasted-key-save');
});

it('stays with its own session, and is forgotten once the message is sent', async () => {
  const onNew = vi.fn();
  const { rerender } = render(<Harness onNew={onNew} />);
  const field = await findField();
  typeInto(field, 'Try it');
  paste(field, KEY);
  await screen.findByTestId('composer-pasted-key');

  rerender(<Harness threadId="thread-2" onNew={onNew} />);
  await waitFor(() => expect(screen.queryByTestId('composer-pasted-key')).toBeNull());
  rerender(<Harness onNew={onNew} />);
  await screen.findByTestId('composer-pasted-key');

  typeInto(await findField(), 'Try it');
  fireEvent.keyDown(await findField(), { key: 'Enter' });
  await waitFor(() => expect(onNew).toHaveBeenCalled());
  expect(JSON.stringify(onNew.mock.calls[0])).not.toContain(KEY);
  await waitFor(() => expect(useHeldKeys.getState().byThread).toEqual({}));
});

it('has only Paste anyway where nothing can be approved', async () => {
  connect(worker, { approval: false });
  await held();
  expect(screen.queryByTestId('composer-pasted-key-save')).toBeNull();
  screen.getByTestId('composer-pasted-key-paste');
});
