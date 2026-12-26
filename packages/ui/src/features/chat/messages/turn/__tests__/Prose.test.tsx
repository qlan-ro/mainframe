/** Markdown outside a message part is drawn as a reply's is (T1b: one dialect). */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { Prose } from '../Prose';

const show = (text: string) =>
  render(
    <TooltipProvider>
      <Prose text={text} />
    </TooltipProvider>,
  );

it.each([
  ['ts', 'ts'],
  ['', 'text'],
])('draws code fenced as “%s” as a block, with its language, its lines and Copy', async (fence, language) => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  show(`Run:\n\n\`\`\`${fence}\nconst a = 1;\nconst b = 2;\nconst c = a + b;\nconsole.log(c);\n\`\`\`\n`);
  const block = screen.getByTestId('chat-code-block');
  expect(block.querySelector('pre')).not.toBeNull();
  const lines = [...block.querySelectorAll('[data-slot="code-block-line"]')].map((line) => line.textContent);
  expect(lines).toEqual(['const a = 1;', 'const b = 2;', 'const c = a + b;', 'console.log(c);']);
  expect(screen.getByText(language)).toBeVisible();
  expect(block.querySelector('.aui-md-inline-code')).toBeNull();
  fireEvent.click(screen.getByTestId('chat-code-copy'));
  await waitFor(() => expect(writeText).toHaveBeenCalledWith(expect.stringContaining('const b = 2;')));
});

it('keeps inline code inline, and a single line break as one', () => {
  const { container } = show('Use `rg`\nthen stop');
  expect(screen.getByText('rg').tagName).toBe('CODE');
  expect(screen.queryByTestId('chat-code-block')).toBeNull();
  expect(container.querySelector('br')).not.toBeNull();
});
