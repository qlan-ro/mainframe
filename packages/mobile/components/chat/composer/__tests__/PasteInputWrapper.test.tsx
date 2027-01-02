import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import React from 'react';

// `PasteInputWrapper` reaches for `expo-paste-input` via a runtime `require()`, which
// Node's CJS loader resolves directly and Vitest's `vi.mock`/`vi.doMock` cannot intercept.
// Stubbing the shared `require.cache` entry is the only way to control what it gets back.

const pasteInputPath = require.resolve('expo-paste-input');

describe('PasteInputWrapper', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    delete require.cache[pasteInputPath];
  });

  it('renders children inside the native wrapper and forwards paste payloads when the module is present', async () => {
    vi.doMock('expo', () => ({ requireOptionalNativeModule: () => ({}) }));

    const NativeTextInputWrapper = ({
      onPaste,
      children,
    }: {
      onPaste: (payload: unknown) => void;
      children: React.ReactNode;
    }) =>
      React.createElement(
        'div',
        {
          'data-testid': 'native-paste-wrapper',
          onClick: () => onPaste({ type: 'images', uris: ['file:///a.png'] }),
        },
        children,
      );

    require.cache[pasteInputPath] = {
      id: pasteInputPath,
      filename: pasteInputPath,
      loaded: true,
      exports: { TextInputWrapper: NativeTextInputWrapper },
    } as NodeJS.Module;

    const { PasteInputWrapper } = await import('../PasteInputWrapper');
    const onPaste = vi.fn();

    render(
      <PasteInputWrapper onPaste={onPaste}>
        <span data-testid="child">hello</span>
      </PasteInputWrapper>,
    );

    const wrapper = screen.getByTestId('native-paste-wrapper');
    expect(screen.getByTestId('child')).toBeTruthy();

    wrapper.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(onPaste).toHaveBeenCalledTimes(1);
    expect(onPaste).toHaveBeenCalledWith({ type: 'images', uris: ['file:///a.png'] });
  });

  it('keeps the native wrapper, which holds smart punctuation off, when no paste is taken', async () => {
    vi.doMock('expo', () => ({ requireOptionalNativeModule: () => ({}) }));
    require.cache[pasteInputPath] = {
      id: pasteInputPath,
      filename: pasteInputPath,
      loaded: true,
      exports: {
        TextInputWrapper: ({ children }: { children: React.ReactNode }) =>
          React.createElement('div', { 'data-testid': 'native-paste-wrapper' }, children),
      },
    } as NodeJS.Module;

    const { PasteInputWrapper } = await import('../PasteInputWrapper');

    render(
      <PasteInputWrapper>
        <span data-testid="child">hello</span>
      </PasteInputWrapper>,
    );

    expect(screen.getByTestId('native-paste-wrapper')).toBeTruthy();
  });

  it('renders children bare and never loads expo-paste-input when the module is absent', async () => {
    const factory = vi.fn(() => ({
      TextInputWrapper: ({ children }: { children: React.ReactNode }) =>
        React.createElement('div', { 'data-testid': 'native-paste-wrapper' }, children),
    }));

    vi.doMock('expo', () => ({ requireOptionalNativeModule: () => null }));
    vi.doMock('expo-paste-input', factory);

    const { PasteInputWrapper } = await import('../PasteInputWrapper');
    const onPaste = vi.fn();

    render(
      <PasteInputWrapper onPaste={onPaste}>
        <span data-testid="child">hello</span>
      </PasteInputWrapper>,
    );

    expect(screen.getByTestId('child')).toBeTruthy();
    expect(screen.queryByTestId('native-paste-wrapper')).toBeNull();
    expect(factory).not.toHaveBeenCalled();
  });
});
