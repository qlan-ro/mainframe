import type { Terminal } from '@xterm/xterm';

interface DomRowFactory {
  _addStyle(element: HTMLElement, style: string): void;
}

interface TerminalInternals {
  _core?: { _renderService?: { _renderer?: { value?: { _rowFactory?: DomRowFactory } } } };
}

// WebKit accepts CSSOM writes under the desktop nonce policy but drops xterm's style attributes.
export function writeCellStylesThroughCssom(term: Terminal): void {
  const factory = (term as unknown as TerminalInternals)._core?._renderService?._renderer?.value?._rowFactory;
  if (typeof factory?._addStyle !== 'function') return;
  factory._addStyle = (element, style) => {
    element.style.cssText += `${style};`;
  };
}
