export type StatusMarkStatus =
  'pending' | 'running' | 'done' | 'failed' | 'cancelled';

export interface StatusMarkProps {
  status?: StatusMarkStatus;
}

export default function StatusMark({ status = 'pending' }: StatusMarkProps) {
  return (
    <span className="status-mark" data-status={status} aria-hidden="true">
      <svg className="status-mark-icon" viewBox="0 0 24 24" fill="none">
        <circle className="status-mark-ring" cx="12" cy="12" r="9" />
        {status === 'done' ? (
          <path className="status-mark-check" d="m7.5 12.25 3 3 6.25-6.5" />
        ) : status === 'failed' || status === 'cancelled' ? (
          <path className="status-mark-cross" d="m8.5 8.5 7 7m0-7-7 7" />
        ) : null}
      </svg>
    </span>
  );
}
