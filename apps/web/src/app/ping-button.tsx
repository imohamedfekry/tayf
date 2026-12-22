'use client';

import { Button } from '@/components/base/buttons/button';
import { pingServer } from '@/lib/socket-client';

export function PingButton() {
  return (
    <Button variant="secondary" size="medium" onClick={pingServer}>
      Check server connection
    </Button>
  );
}
