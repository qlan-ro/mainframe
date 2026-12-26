import React from 'react';
import { getHost } from '../../lib/host';
import { ErrorState } from './ErrorState';

interface MfErrorBoundaryProps {
  children: React.ReactNode;
  part?: string;
  hidden?: boolean;
  /** What the part shows, such as the session's id. A new one gets a fresh try. */
  resetKey?: string | null;
  /** The part shows a file that is saved on disk, so the message can say it is safe. */
  file?: boolean;
  onReset?: () => void;
}

interface MfErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
  componentStack: string | null;
}

export class MfErrorBoundary extends React.Component<MfErrorBoundaryProps, MfErrorBoundaryState> {
  state: MfErrorBoundaryState = { hasError: false, error: null, componentStack: null };

  static getDerivedStateFromError(error: Error): Partial<MfErrorBoundaryState> {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    const componentStack = info.componentStack ?? null;
    this.setState({ componentStack });
    getHost().log('error', 'mf-error-boundary', error.message, {
      stack: error.stack ?? null,
      componentStack,
    });
  }

  // Not in getDerivedStateFromProps: it would also clear the error of the very render that failed, and loop.
  componentDidUpdate(before: MfErrorBoundaryProps, { hasError }: MfErrorBoundaryState): void {
    if (hasError && this.state.hasError && before.resetKey !== this.props.resetKey) this.clear();
  }

  clear(): void {
    this.setState({ hasError: false, error: null, componentStack: null });
  }

  reset = (): void => {
    this.clear();
    this.props.onReset?.();
  };

  render(): React.ReactNode {
    if (this.state.hasError) {
      if (this.props.hidden) return null;
      return (
        <ErrorState
          part={this.props.part}
          file={this.props.file}
          embedded={!!this.props.part}
          error={this.state.error}
          componentStack={this.state.componentStack}
          onRetry={this.reset}
        />
      );
    }
    return this.props.children;
  }
}
