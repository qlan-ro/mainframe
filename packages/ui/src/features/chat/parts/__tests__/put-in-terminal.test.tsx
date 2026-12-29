/** The button that types an answer's command into a terminal. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TooltipProvider } from '@/components/ui/tooltip';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { useActiveBasesStore } from '@/store/active-bases-store';
import { onSurfaceIntent } from '@/store/surface-intents';
import { MarkdownBody } from '../markdown-text';

const intents = vi.fn();
let stop: () => void;
const here = getActiveDaemon();
const fence = (code: string, language = 'bash') => `Run this:\n\n\`\`\`${language}\n${code}\n\`\`\``;
const show = (text: string) => render(<MarkdownBody text={text} />, { wrapper: TooltipProvider });
const button = () => screen.queryByRole('button', { name: 'Put in terminal' });

beforeEach(() => {
  intents.mockClear();
  stop = onSurfaceIntent(intents);
  useActiveBasesStore.setState({ bases: { projectPath: '/shop' }, scopeKey: 'p:/shop' });
});
afterEach(() => {
  stop();
  setActiveDaemon(here);
});

it.each([
  ['a command', 'pnpm db:seed --invoices 2000', 'pnpm db:seed --invoices 2000'],
  ['its prompt sign and comment', '# fill the database\n$ pnpm db:seed', 'pnpm db:seed'],
  ['a command over several lines', 'docker run \\\n  --rm \\\n  shop', 'docker run --rm shop'],
])('types %s in the session’s folder, by keyboard too', async (_what, code, command) => {
  show(fence(code));
  await userEvent.tab();
  while (document.activeElement !== button()) await userEvent.tab();
  await userEvent.keyboard('{Enter}');
  expect(intents).toHaveBeenCalledExactlyOnceWith({ type: 'new-terminal', folder: '/shop', command });
});

it.each([
  ['several commands, as each line break would run one', fence('cd shop\nrm -rf dist')],
  ['a hidden control character', fence('echo hi\u001b[201~')],
  ['other code', fence('const a = 1;', 'ts')],
  ['text in no language', fence('pnpm test', '')],
])('is not there for %s', (_what, text) => {
  show(text);
  expect(screen.getByTestId('chat-code-copy')).toBeInTheDocument();
  expect(button()).toBeNull();
});

it('is not there when the folder is on another computer', () => {
  setActiveDaemon({ ...here, id: 'studio', kind: 'remote' });
  show(fence('pnpm test'));
  expect(button()).toBeNull();
});
