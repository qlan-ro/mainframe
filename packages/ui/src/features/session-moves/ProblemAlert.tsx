import { TriangleAlert } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import type { Problem } from './review-rules';

/** Why a hand-off can't go on, and what to do about it. */
export function ProblemAlert({ problem }: { problem: Problem | undefined }) {
  if (!problem) return null;
  return (
    <Alert variant="fail" data-testid="hand-off-problem">
      <TriangleAlert />
      <AlertTitle className="line-clamp-none">{problem.title}</AlertTitle>
      {problem.detail && <AlertDescription>{problem.detail}</AlertDescription>}
    </Alert>
  );
}
