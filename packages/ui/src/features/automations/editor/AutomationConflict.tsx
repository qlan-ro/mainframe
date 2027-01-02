import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import type { ActionCatalogEntry, AutomationSummary } from '../contract';
import { StepOutline } from '../details/StepOutline';
import { TriggerChips } from '../library/TriggerChips';

interface Props {
  latest: AutomationSummary;
  projects: { id: string; name: string }[];
  catalog: ActionCatalogEntry[];
  choose: (keep: boolean) => void;
}

export function AutomationConflict({ latest, projects, catalog, choose }: Props) {
  const { definition, projectId } = latest;
  const project = projectId ? (projects.find((p) => p.id === projectId)?.name ?? projectId) : 'Every project';
  return (
    <div role="alert" className="mx-auto grid max-h-[45%] w-full max-w-[620px] gap-2 overflow-auto px-6 py-3 text-sm">
      <p>This automation changed while you were editing. This is the saved version.</p>
      <div className="grid gap-2 overflow-auto border-l border-border pl-3 break-words text-muted-foreground">
        <p>
          <strong className="text-foreground">{latest.name}</strong> · {project} ·{' '}
          <span>{latest.enabled ? 'On' : 'Off'}</span>
        </p>
        {latest.description && <p className="whitespace-pre-wrap">{latest.description}</p>}
        <TriggerChips triggers={definition.triggers} />
        <StepOutline steps={definition.steps} context={{ definition, catalog }} />
        <Collapsible>
          <CollapsibleTrigger asChild>
            <Button size="sm" variant="outline" data-testid="automations-editor-settings">
              Saved triggers and steps
            </Button>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <pre className="mt-2 text-xs whitespace-pre-wrap break-all">{JSON.stringify(definition, null, 2)}</pre>
          </CollapsibleContent>
        </Collapsible>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" data-testid="automations-editor-keep" onClick={() => choose(true)}>
          Keep editing mine
        </Button>
        <Button size="sm" variant="ghost" data-testid="automations-editor-use-latest" onClick={() => choose(false)}>
          Discard mine
        </Button>
      </div>
    </div>
  );
}
