/**
 * AgentConfig — the Agent step's request, written straight on its card, with
 * the model, permission and worktree in words beneath it and an advanced
 * disclosure for the fields nobody touches twice (`steps/agent/`).
 */
import { useState } from 'react';
import { useAdapters } from '@/store/adapters';
import type { AskAgentStep } from '../contract';
import { textToChipText } from '../domain/chip-text-convert';
import type { TokenDescriptor } from '../domain/tokens';
import { expectedOutputGap } from '../domain/validate';
import { TriggerTextField } from '../fields/TriggerTextField';
import { singlePart } from './action-fields';
import { AdvancedSection, AdvancedToggle } from './agent/AdvancedSection';
import { ModelMenu } from './agent/ModelMenu';
import { PermissionMenu } from './agent/PermissionMenu';
import { resolveStepAdapter } from './agent/resolve-step-adapter';
import { useSavedProvider } from './agent/use-saved-provider';
import { WorktreeMenu } from './agent/WorktreeMenu';

export interface AgentConfigProps {
  step: AskAgentStep;
  onChange: (next: AskAgentStep) => void;
  tokens: TokenDescriptor[];
  testId: string;
}

export function AgentConfig({ step, onChange, tokens, testId }: AgentConfigProps) {
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const { saved, reload } = useSavedProvider(resolveStepAdapter(useAdapters(), step.adapterId)?.id);
  const patch = (next: Partial<AskAgentStep>) => onChange({ ...step, ...next });

  return (
    <div data-testid={`${testId}-pane`} className="-ml-2 rounded-md has-[textarea:focus-visible]:focus-line-inset">
      <TriggerTextField
        value={singlePart(step.prompt)}
        onChange={(prompt) => patch({ prompt: textToChipText(prompt) })}
        scope={tokens}
        adapterId={step.adapterId}
        placeholder="What should the agent do?"
        minHeight={56}
        bare
        required
        testId={`${testId}-prompt`}
      />

      <div data-testid={`${testId}-toolbar`} className="flex items-center justify-between gap-2 px-2 pt-1 pb-1.5">
        <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1">
          <ModelMenu
            adapterId={step.adapterId}
            model={step.model}
            permissionMode={step.permissionMode}
            saved={saved}
            onOpen={reload}
            onChange={patch}
            testId={testId}
          />
          <PermissionMenu
            adapterId={step.adapterId}
            value={step.permissionMode}
            saved={saved}
            onOpen={reload}
            onChange={patch}
            testId={testId}
          />
          <WorktreeMenu worktree={step.worktree} onChange={patch} tokens={tokens} testId={testId} />
        </div>
        <AdvancedToggle
          open={advancedOpen}
          missing={!advancedOpen && !!step.expects?.some(expectedOutputGap)}
          onToggle={() => setAdvancedOpen((o) => !o)}
          testId={testId}
        />
      </div>

      {advancedOpen && <AdvancedSection step={step} onChange={patch} testId={testId} />}
    </div>
  );
}
