/**
 * Labels, assignees, milestone and dependencies — the block below the fold of
 * the edit modal. Split out to keep that file inside the size limit.
 */
import type { RefObject } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { Todo } from '@/lib/api/todos';
import { DependencyPicker } from './DependencyPicker';
import { LabelAutocomplete } from './LabelAutocomplete';

interface TaskMetaFieldsProps {
  labelList: string[];
  onLabelChange: (value: string[]) => void;
  labelDraft: string;
  onLabelDraftChange: (value: string) => void;
  /** A save waits for the typed text to become a label or go. */
  askLabel: boolean;
  labelInput: RefObject<HTMLInputElement | null>;
  allLabels: string[];
  assignees: string;
  onAssigneesChange: (value: string) => void;
  milestone: string;
  onMilestoneChange: (value: string) => void;
  dependencies: number[];
  onDepsChange: (value: number[]) => void;
  currentNumber?: number;
  allTodos: Todo[];
}

export function TaskMetaFields({
  labelList,
  onLabelChange,
  labelDraft,
  onLabelDraftChange,
  askLabel,
  labelInput,
  allLabels,
  assignees,
  onAssigneesChange,
  milestone,
  onMilestoneChange,
  dependencies,
  onDepsChange,
  currentNumber,
  allTodos,
}: TaskMetaFieldsProps) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <Label>Labels</Label>
        <LabelAutocomplete
          value={labelList}
          onChange={onLabelChange}
          draft={labelDraft}
          onDraftChange={onLabelDraftChange}
          ask={askLabel}
          inputRef={labelInput}
          allLabels={allLabels}
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="tasks-edit-assignees">Assignees</Label>
        <Input
          id="tasks-edit-assignees"
          data-testid="tasks-edit-assignees"
          value={assignees}
          onChange={(e) => onAssigneesChange(e.target.value)}
          placeholder="Comma-separated — e.g. alice, bob"
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="tasks-edit-milestone">Milestone</Label>
        <Input
          id="tasks-edit-milestone"
          data-testid="tasks-edit-milestone"
          value={milestone}
          onChange={(e) => onMilestoneChange(e.target.value)}
          placeholder="e.g. v1.0, Q1 2026"
        />
      </div>

      <DependencyPicker
        currentNumber={currentNumber}
        allTodos={allTodos}
        value={dependencies}
        onChange={onDepsChange}
      />
    </div>
  );
}
