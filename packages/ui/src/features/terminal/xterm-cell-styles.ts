import type { Terminal } from '@xterm/xterm';

interface DomRowFactory {
  _addStyle(element: HTMLElement, style: string): void;
}

interface TerminalInternals {
  _core?: { _renderService?: { _renderer?: { value?: { _rowFactory?: DomRowFactory } } } };
}

/**
 * xterm 6's DOM renderer writes per-cell colours (minimum contrast, truecolour, selection) as a
 * `style` attribute, which WebKit drops under the desktop's nonce style policy. CSSOM writes pass.
 * terminal-cell-colours.test.tsx fails if an xterm upgrade moves this hook.
 */
export function writeCellStylesThroughCssom(term: Terminal): void {
  const factory = (term as unknown as TerminalInternals)._core?._renderService?._renderer?.value?._rowFactory;
  if (typeof factory?._addStyle !== 'function') return;
  factory._addStyle = (element, style) => {
    element.style.cssText += `${style};`;
  };
}
