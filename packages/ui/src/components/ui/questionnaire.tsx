'use client';

/**
 * shadcn Questionnaire (`npx shadcn add questionnaire`, radix-vega), on the
 * `@shadcn/react/questionnaire` primitive. The parts, their slots and their
 * state attributes are the registry's; the classes follow Mainframe's tokens:
 * plain rows whose marks stand in one column and whose words in the next, the solid
 * focus line (C3), and the deep-blue fill for a chosen indicator.
 *
 * Mainframe additions, both documented by the primitive's own state:
 * - The navigation parts take Mainframe's gate button sizes from the caller.
 * - `QuestionnaireItem` draws the inset focus line when the kit moves keyboard
 *   focus onto it (the next question after Enter).
 * - A click on a typed answer that isn't the chosen one chooses it again. Until then its text is grey.
 */
import * as React from 'react';
import { Questionnaire as QuestionnairePrimitive } from '@shadcn/react/questionnaire';
import { Check } from 'lucide-react';
import { cn } from '@/lib/utils';
import { buttonVariants, type Button } from '@/components/ui/button';

type ButtonLook = Pick<React.ComponentProps<typeof Button>, 'size' | 'variant'>;

function Questionnaire({ className, ...props }: React.ComponentProps<typeof QuestionnairePrimitive.Root>) {
  return (
    <QuestionnairePrimitive.Root
      data-slot="questionnaire"
      className={cn('flex w-full min-w-0 flex-col', className)}
      {...props}
    />
  );
}

function QuestionnaireProgress({ className, ...props }: React.ComponentProps<typeof QuestionnairePrimitive.Progress>) {
  return (
    <QuestionnairePrimitive.Progress
      data-slot="questionnaire-progress"
      className={cn('w-fit text-caption font-medium text-muted-foreground tabular-nums', className)}
      {...props}
    />
  );
}

function QuestionnaireItem({ className, ...props }: React.ComponentProps<typeof QuestionnairePrimitive.Item>) {
  return (
    <QuestionnairePrimitive.Item
      data-slot="questionnaire-item"
      className={cn('flex min-w-0 flex-col border-0 p-0 outline-none focus-visible:focus-line-inset', className)}
      {...props}
    />
  );
}

function QuestionnaireTitle({ className, ...props }: React.ComponentProps<typeof QuestionnairePrimitive.Title>) {
  return (
    <QuestionnairePrimitive.Title
      data-slot="questionnaire-title"
      className={cn('text-title font-semibold text-pretty text-foreground', className)}
      {...props}
    />
  );
}

function QuestionnaireDescription({
  className,
  ...props
}: React.ComponentProps<typeof QuestionnairePrimitive.Description>) {
  return (
    <QuestionnairePrimitive.Description
      data-slot="questionnaire-description"
      className={cn('text-meta/[1.45] text-pretty text-muted-foreground', className)}
      {...props}
    />
  );
}

function QuestionnaireChoices({ className, ...props }: React.ComponentProps<typeof QuestionnairePrimitive.Choices>) {
  return (
    <QuestionnairePrimitive.Choices
      data-slot="questionnaire-choices"
      className={cn('group/questionnaire-choices grid min-w-0 grid-cols-1', className)}
      {...props}
    />
  );
}

const CHOICE =
  'group/questionnaire-choice relative flex cursor-pointer items-start gap-2.5 -mx-2 rounded-md px-2 py-1.5 text-start text-transcript/[1.45] transition-colors outline-none select-none hover:bg-sidebar-accent has-[input:focus-visible]:focus-line-inset data-disabled:cursor-default data-disabled:hover:bg-transparent';

const INDICATOR =
  'pointer-events-none relative flex size-4 shrink-0 translate-y-0.5 items-center justify-center rounded-[4px] border border-muted-foreground group-data-[type=radio]/questionnaire-choice:rounded-full group-data-invalid/questionnaire-choice:border-fail group-data-checked/questionnaire-choice:border-accent-fill group-data-checked/questionnaire-choice:bg-accent-fill group-data-checked/questionnaire-choice:text-white group-[[data-disabled][data-checked]]/questionnaire-choice:border-muted-foreground group-[[data-disabled][data-checked]]/questionnaire-choice:bg-muted-foreground group-[[data-disabled][data-checked]]/questionnaire-choice:text-card';

function QuestionnaireChoice({
  children,
  className,
  ...props
}: React.ComponentProps<typeof QuestionnairePrimitive.Choice>) {
  return (
    <QuestionnairePrimitive.Choice data-slot="questionnaire-choice" className={cn(CHOICE, className)} {...props}>
      <QuestionnairePrimitive.ChoiceInput
        data-slot="questionnaire-choice-input"
        className="absolute inset-0 z-10 size-full cursor-pointer opacity-0 disabled:cursor-default"
      />
      <span aria-hidden="true" data-slot="questionnaire-choice-indicator" className={INDICATOR}>
        <span
          data-slot="questionnaire-choice-indicator-dot"
          className="hidden size-1.5 rounded-full bg-current group-data-[type=checkbox]/questionnaire-choice:hidden group-data-checked/questionnaire-choice:block"
        />
        <Check
          data-slot="questionnaire-choice-indicator-check"
          className="hidden size-3 group-data-[type=radio]/questionnaire-choice:hidden group-data-checked/questionnaire-choice:block"
        />
      </span>
      <QuestionnairePrimitive.ChoiceLabel
        data-slot="questionnaire-choice-label"
        className="flex min-w-0 flex-1 flex-col gap-px"
      >
        {children}
      </QuestionnairePrimitive.ChoiceLabel>
      <QuestionnairePrimitive.ChoiceShortcut
        data-slot="questionnaire-choice-shortcut"
        className="pointer-events-none ms-auto hidden shrink-0 text-meta/5 text-muted-foreground tabular-nums group-data-[shortcut]/questionnaire-choice:block"
      />
    </QuestionnairePrimitive.Choice>
  );
}

function QuestionnaireChoiceDescription({ className, ...props }: React.ComponentProps<'span'>) {
  return (
    <span
      data-slot="questionnaire-choice-description"
      className={cn('text-meta/[1.45] text-muted-foreground', className)}
      {...props}
    />
  );
}

const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;

/** The kit chooses a typed answer only on a change, and names the field only while it is chosen. */
function chooseTyped({ currentTarget: input }: React.MouseEvent<HTMLInputElement>) {
  const text = input.value;
  if (!text.trim() || input.name) return;
  input.value = '';
  // Past React's own setter, so that it sees a change.
  setValue.call(input, text);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

function QuestionnaireInput({ className, ...props }: React.ComponentProps<typeof QuestionnairePrimitive.Input>) {
  return (
    <div data-slot="questionnaire-input-wrapper" className="group/questionnaire-input relative w-full min-w-0">
      <QuestionnairePrimitive.Input
        data-slot="questionnaire-input"
        className={cn(
          'h-8 w-full min-w-0 rounded-md border border-transparent bg-chrome-chip pr-2.5 pl-[calc(1.625rem-1px)] text-row text-foreground shadow-none transition-colors outline-none placeholder:text-muted-foreground focus-visible:focus-line-inset disabled:cursor-default aria-invalid:border-fail [&:not([name])]:text-muted-foreground',
          className,
        )}
        onMouseDown={chooseTyped}
        {...props}
      />
    </div>
  );
}

function QuestionnaireError({ className, ...props }: React.ComponentProps<typeof QuestionnairePrimitive.Error>) {
  return (
    <QuestionnairePrimitive.Error
      data-slot="questionnaire-error"
      className={cn('text-meta text-fail', className)}
      {...props}
    />
  );
}

function QuestionnaireActions({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="questionnaire-actions" className={cn('flex items-center gap-2', className)} {...props} />;
}

function QuestionnairePrevious({
  children,
  className,
  size = 'sm',
  variant = 'outline',
  ...props
}: React.ComponentProps<typeof QuestionnairePrimitive.Previous> & ButtonLook) {
  return (
    <QuestionnairePrimitive.Previous
      data-slot="questionnaire-previous"
      className={cn(buttonVariants({ size, variant }), 'data-hidden:hidden', className)}
      {...props}
    >
      {children ?? 'Previous'}
    </QuestionnairePrimitive.Previous>
  );
}

function QuestionnaireSkip({
  children,
  className,
  size = 'sm',
  variant = 'outline',
  ...props
}: React.ComponentProps<typeof QuestionnairePrimitive.Skip> & ButtonLook) {
  return (
    <QuestionnairePrimitive.Skip
      data-slot="questionnaire-skip"
      className={cn(buttonVariants({ size, variant }), 'data-hidden:hidden', className)}
      {...props}
    >
      {children ?? 'Skip'}
    </QuestionnairePrimitive.Skip>
  );
}

function QuestionnaireNext({
  children,
  className,
  size = 'sm',
  variant = 'default',
  ...props
}: React.ComponentProps<typeof QuestionnairePrimitive.Next> & ButtonLook) {
  return (
    <QuestionnairePrimitive.Next
      data-slot="questionnaire-next"
      className={cn(buttonVariants({ size, variant }), 'data-hidden:hidden', className)}
      {...props}
    >
      {children ?? 'Next'}
    </QuestionnairePrimitive.Next>
  );
}

function QuestionnaireSubmit({
  children,
  className,
  size = 'sm',
  variant = 'default',
  ...props
}: React.ComponentProps<typeof QuestionnairePrimitive.Submit> & ButtonLook) {
  return (
    <QuestionnairePrimitive.Submit
      data-slot="questionnaire-submit"
      className={cn(buttonVariants({ size, variant }), 'data-hidden:hidden', className)}
      {...props}
    >
      {children ?? 'Submit'}
    </QuestionnairePrimitive.Submit>
  );
}

export {
  Questionnaire,
  QuestionnaireActions,
  QuestionnaireChoice,
  QuestionnaireChoiceDescription,
  QuestionnaireChoices,
  QuestionnaireDescription,
  QuestionnaireError,
  QuestionnaireInput,
  QuestionnaireItem,
  QuestionnaireNext,
  QuestionnairePrevious,
  QuestionnaireProgress,
  QuestionnaireSkip,
  QuestionnaireSubmit,
  QuestionnaireTitle,
};
