'use client';

import { useEffect, useRef, useState } from 'react';

export interface FoldSendProps {
  onSend?: () => boolean | Promise<boolean>;
  onSuccess?: () => void;
  onError?: (reason: unknown) => void;
  label?: string;
  pendingLabel?: string;
  successLabel?: string;
  retryLabel?: string;
  resetDelay?: number;
  disabled?: boolean;
  className?: string;
}

type Stage = 'ready' | 'fold' | 'wait' | 'fly' | 'done' | 'error';

const FOLD_DURATION = 260;
const FLIGHT_DURATION = 260;

export default function FoldSend({
  onSend,
  onSuccess,
  onError,
  label = 'Send message',
  pendingLabel = 'Sending',
  successLabel = 'Sent',
  retryLabel = 'Try again',
  resetDelay = 900,
  disabled = false,
  className = '',
}: FoldSendProps) {
  const [stage, setStage] = useState<Stage>('ready');
  const lock = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const version = useRef(0);

  useEffect(
    () => () => {
      version.current++;
      clearTimeout(timer.current);
    },
    [],
  );

  const pending = stage === 'fold' || stage === 'wait' || stage === 'fly';
  const done = stage === 'done';
  const failed = stage === 'error';
  const text = done
    ? successLabel
    : failed
      ? retryLabel
      : pending
        ? pendingLabel
        : label;

  const send = () => {
    if (disabled || lock.current) return;

    lock.current = true;
    const token = ++version.current;
    const active = () => token === version.current;
    const later = (ms: number, fn: () => void) => {
      timer.current = setTimeout(() => {
        if (active()) fn();
      }, ms);
    };
    const finish = () => {
      setStage('done');
      later(Math.max(0, resetDelay), () => {
        setStage('ready');
        lock.current = false;
      });
      onSuccess?.();
    };
    let folded = false;
    let result: 'pending' | 'sent' | 'failed' = 'pending';
    let error: unknown;
    const settle = () => {
      if (!active() || !folded) return;
      if (result === 'pending') {
        setStage('wait');
        return;
      }
      if (result === 'failed') {
        lock.current = false;
        setStage('error');
        onError?.(error);
        return;
      }
      setStage('fly');
      later(FLIGHT_DURATION, finish);
    };

    setStage('fold');
    later(FOLD_DURATION, () => {
      folded = true;
      settle();
    });

    Promise.resolve()
      .then(() => {
        if (active()) return onSend?.();
        return false;
      })
      .then(
        (sent) => {
          result = sent === false ? 'failed' : 'sent';
          if (result === 'failed') error = new Error('Message was not sent');
          settle();
        },
        (reason: unknown) => {
          error = reason;
          result = 'failed';
          settle();
        },
      );
  };

  return (
    <button
      type="button"
      className={`fold-send-button ${className}`}
      data-state={stage}
      disabled={disabled || pending || done}
      aria-label={failed ? retryLabel : text}
      aria-disabled={disabled || pending || done}
      aria-busy={pending}
      onClick={send}
    >
      <svg
        aria-hidden="true"
        className="fold-send-icon"
        viewBox="0 0 32 32"
        fill="none"
      >
        {done ? (
          <path className="fold-send-result" d="m5.5 16 7 7L26.5 9" />
        ) : failed ? (
          <path
            className="fold-send-retry"
            d="M5 11a12 12 0 1 1 0 10M5 4v8h8"
          />
        ) : (
          <>
            <path
              className="fold-send-plane"
              d="M4 12 Q2 11 4 10.4 L26 3.8 Q29 3 28 6 L21 28 Q20.4 30 19.3 28 L14 18 Q13.8 17.5 13.2 17.2 Z"
            />
            <path className="fold-send-crease" d="M14 18 27.5 4.5" />
          </>
        )}
      </svg>
      <span className="sr-only" role="status" aria-live="polite">
        {pending
          ? pendingLabel
          : done
            ? successLabel
            : failed
              ? retryLabel
              : ''}
      </span>
    </button>
  );
}
