import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { AutomationRecommendation, SetupAdvisorReport } from '@qlan-ro/mainframe-types';
import { SetupAdvisorSheet } from '../SetupAdvisorSheet';
import { makeRec, makeReport } from './fixtures';

const MCP = makeRec({
  id: 'supabase',
  signal: '@supabase/supabase-js in package.json',
  why: 'Query your database from Claude Code.',
  command: 'claude mcp add supabase\nclaude mcp list',
});
const HOOKS = makeRec({
  id: 'block-edits',
  category: 'hooks',
  command: '{\n  "hooks": {}\n}',
  targetPath: '.claude/settings.json',
});
const SUBAGENTS = makeRec({
  id: 'security-reviewer',
  category: 'subagents',
  command: '---\nname: security-reviewer\n---',
  targetPath: '.claude/agents/security-reviewer.md',
});
const PLUGINS = makeRec({ id: 'frontend-design', category: 'plugins', command: '/plugin install frontend-design' });

function renderSheet(report: SetupAdvisorReport) {
  const onSetup = vi.fn();
  render(
    <SetupAdvisorSheet
      report={report}
      loading={false}
      error={null}
      copiedIds={new Set()}
      onCopy={vi.fn()}
      onRetry={vi.fn()}
      onSetup={onSetup}
    />,
  );
  return onSetup;
}
describe('SetupAdvisorSheet', () => {
  it('prefills only selected steps and excludes credentials, detected signals and completed steps', () => {
    const secret = makeRec({ id: 'github', command: '--header "Authorization: Bearer YOUR_GITHUB_PAT"' });
    const done = makeRec({ id: 'done', configuredAt: '.mcp.json' });
    const start = renderSheet(makeReport([MCP, secret, done, HOOKS, PLUGINS]));
    expect(screen.getByText('1 of 5 set up')).toBeVisible();
    expect(screen.getByText(/Set up in .mcp.json/)).toBeVisible();
    expect(screen.getAllByRole('checkbox')).toHaveLength(3);
    fireEvent.click(screen.getByRole('checkbox', { name: MCP.title }));
    fireEvent.click(screen.getByRole('checkbox', { name: HOOKS.title }));
    fireEvent.click(screen.getByRole('button', { name: 'Set up in a new session' }));
    const text = start.mock.calls[0]?.[0];
    for (const value of [MCP.command, HOOKS.command, HOOKS.targetPath]) expect(text).toContain(value);
    for (const value of [secret.command, MCP.signal, PLUGINS.command]) expect(text).not.toContain(value);
  });
  it('gives the setup session a terminal command for a plugin', () => {
    const start = renderSheet(makeReport([PLUGINS]));
    fireEvent.click(screen.getByRole('checkbox', { name: PLUGINS.title }));
    fireEvent.click(screen.getByRole('button', { name: 'Set up in a new session' }));
    expect(start.mock.calls[0]?.[0]).toContain('claude plugin install frontend-design');
  });
  it.each([MCP, HOOKS, SUBAGENTS, PLUGINS])(
    'expands $id with its complete instructions',
    (rec: AutomationRecommendation) => {
      renderSheet(makeReport([rec]));
      expect(screen.queryByTestId('automation-recommender-copy-' + rec.id)).toBeNull();
      fireEvent.click(screen.getByText(rec.title));
      expect(screen.getByRole('button', { name: 'Copy' })).toBeVisible();
      expect(document.body.textContent).toContain(rec.command);
      if (rec.targetPath) expect(document.body.textContent).toContain(rec.targetPath);
    },
  );
});

it('explains empty and sparse reports', () => {
  renderSheet(makeReport([], []));
  expect(screen.getByText(/few signals/)).toBeVisible();
  expect(screen.getByText(/No recommendations/)).toBeVisible();
});
