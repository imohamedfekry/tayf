'use client';

import { pingServer } from '@/lib/socket-client';

export function PingButton() {
  return (
    <button
      className="rounded border px-4 py-2"
      onClick={pingServer}
      type="button"
    >
      Check server connection
    </button>
  );
}
