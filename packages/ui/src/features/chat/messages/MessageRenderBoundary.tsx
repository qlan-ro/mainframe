import React, { useEffect, useRef } from 'react';
import { useMessageSelector } from '../view-model/message-data';

function FailedMessage({ retry }: { retry: () => void }) {
  const content = useMessageSelector((message) => message.content);
  const failed = useRef(content);
  useEffect(() => {
    if (failed.current !== content) retry();
  }, [content, retry]);
  return (
    <p role="status" className="text-xs text-fail">
      Couldn’t display this message.
    </p>
  );
}

export class MessageRenderBoundary extends React.Component<{ children: React.ReactNode }, { hasError: boolean }> {
  state = { hasError: false };

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  componentDidCatch(error: Error): void {
    console.warn('[message-render-boundary] message render failed', error.message);
  }

  retry = () => this.setState({ hasError: false });

  render(): React.ReactNode {
    return this.state.hasError ? <FailedMessage retry={this.retry} /> : this.props.children;
  }
}
