import { describe, it, expect } from 'vitest';
import { logLineColor } from '../ConsolePage';
import { consoleLines } from '../console-lines';
import { MV_LIGHT } from '../../../theme/tokens';

const t = MV_LIGHT;
const base = { timestamp: 0 };

describe('logLineColor', () => {
  it('colors error-level lines red', () => {
    expect(logLineColor(t, { ...base, level: 'error', text: 'boom' })).toBe(t.red);
  });

  it('colors warn-level lines amber', () => {
    expect(logLineColor(t, { ...base, level: 'warn', text: 'careful' })).toBe('#ff9f0a');
  });

  it('colors shell prompt lines ($ ) as terminal foreground', () => {
    expect(logLineColor(t, { ...base, level: 'info', text: '$ pnpm start' })).toBe('#e7e6e3');
  });

  it('colors shell prompt lines (> ) as comments', () => {
    expect(logLineColor(t, { ...base, level: 'info', text: '> next dev' })).toBe('#7a7a82');
  });

  it('colors success checkmark lines green', () => {
    expect(logLineColor(t, { ...base, level: 'info', text: '✓ compiled successfully' })).toBe('#30d158');
  });

  it('colors hot reload lines cyan', () => {
    expect(logLineColor(t, { ...base, level: 'info', text: 'Hot reload complete' })).toBe('#5ac8fa');
  });

  it('colors indented lines as comments', () => {
    expect(logLineColor(t, { ...base, level: 'info', text: '  nested detail' })).toBe('#7a7a82');
  });

  it('colors plain non-indented output lines as comments', () => {
    expect(logLineColor(t, { ...base, level: 'info', text: 'GET /api/health 200 3ms' })).toBe('#7a7a82');
  });
});

describe('consoleLines', () => {
  const ESC = String.fromCharCode(27);
  const texts = (...chunks: string[]) =>
    consoleLines(chunks.map((text) => ({ ...base, level: 'info' as const, text }))).map(({ text }) => text);

  it.each([
    ['a colour code cut in two', [`${ESC}[3`, '2mok', `${ESC}[0m\n`], ['ok']],
    ['a line cut in two', ['ready on ', 'port 3000\r', '\nnext\n'], ['ready on port 3000', 'next']],
    ['a code whose end has not come', ['ok\n', `${ESC}[3`], ['ok']],
    ['a progress line drawn again', ['10%\r', '20%\r90%'], ['90%']],
    ['blank lines', ['a\n\n  b\n'], ['a', '', '  b']],
  ])('shows %s as it reads in a terminal', (_name, chunks, lines) => {
    expect(texts(...chunks)).toEqual(lines);
  });

  it('starts on a whole line once older output is dropped', () => {
    const chunks = Array.from({ length: 501 }, (_, i) => `2mline ${i}\n${ESC}[3`);
    expect(texts(...chunks).slice(0, 2)).toEqual(['line 1', 'line 2']);
  });

  it('keeps the two streams apart, so an error stays red', () => {
    const lines = consoleLines([
      { ...base, level: 'info', text: 'GET /\n' },
      { ...base, level: 'error', text: 'boom\n' },
    ]);
    expect(lines.map(({ level, text }) => [level, text])).toEqual([
      ['info', 'GET /'],
      ['error', 'boom'],
    ]);
  });
});
