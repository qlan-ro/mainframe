/** The commit message in Review: written from the session when Review opens, and the person's to change. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { gitWriteCommitMessage } from '@/lib/api/git';
import { keepMessage, typedMessage, useReviewWork } from './review-work';

interface CommitMessageOptions {
  session: string;
  open: boolean;
  /** There are changes to describe, and Git has no message of its own for them. */
  wanted: boolean;
  port: number;
  projectId: string | undefined;
  chatId: string | undefined;
}

export interface CommitMessage {
  message: string;
  setMessage: (value: string) => void;
  /** Whether a text from the session is on its way or in the box. */
  source: 'writing' | 'session' | null;
  rewrite: () => void;
}

export function useCommitMessage(options: CommitMessageOptions): CommitMessage {
  const { session, open, wanted, port, projectId, chatId } = options;
  const typed = useReviewWork((all) => all[session]?.message);
  const [written, setWritten] = useState('');
  const [source, setSource] = useState<CommitMessage['source']>(null);
  /** The latest request; typing gives up on it. */
  const asked = useRef<object | null>(null);
  /** Whether this visit had its text, or began without one. */
  const begun = useRef(false);

  useEffect(() => {
    if (!open) return;
    setWritten('');
    setSource(null);
    begun.current = typedMessage(session) !== undefined;
    return () => {
      asked.current = null;
    };
  }, [open, session]);

  const write = useCallback(async () => {
    if (!projectId || !chatId) return;
    const request = {};
    asked.current = request;
    setSource('writing');
    const answer = await gitWriteCommitMessage(port, projectId, chatId).catch((error: unknown) => {
      console.warn('[review] no commit message was written', error);
      return null;
    });
    if (asked.current !== request) return;
    asked.current = null;
    if (answer) {
      setWritten(answer);
      keepMessage(session, undefined);
    }
    setSource((before) => (answer ? 'session' : before === 'writing' ? null : before));
  }, [port, projectId, chatId, session]);

  const first = open && wanted;
  useEffect(() => {
    if (!first || begun.current) return;
    begun.current = true;
    void write();
  }, [first, session, write]);

  const type = useCallback(
    (value: string) => {
      begun.current = true;
      if (asked.current) {
        asked.current = null;
        setSource(null);
      }
      setWritten('');
      keepMessage(session, value);
    },
    [session],
  );

  return { message: typed ?? written, setMessage: type, source, rewrite: () => void write() };
}
