import { createHmac, timingSafeEqual } from 'node:crypto';

const TICKET_DOMAIN = 'tayf/ticket/v1|';
const TICKET_BYTES = 16;
const TICKET_PATTERN = /^[A-Za-z0-9_-]{22}$/;

export type PairSide = 0 | 1;

export class PairTicketService {
  constructor(private readonly secret: string) {
    if (Buffer.byteLength(secret) < 32) {
      throw new Error('PAIR_TICKET_SECRET must be at least 32 bytes');
    }
  }

  create(roomId: string, side: PairSide): string {
    return this.mac(roomId, side).toString('base64url');
  }

  verify(roomId: string, side: PairSide, ticket: string): boolean {
    if (!TICKET_PATTERN.test(ticket)) return false;
    const supplied = Buffer.from(ticket, 'base64url');
    if (
      supplied.length !== TICKET_BYTES ||
      supplied.toString('base64url') !== ticket
    ) {
      return false;
    }
    return timingSafeEqual(supplied, this.mac(roomId, side));
  }

  private mac(roomId: string, side: PairSide): Buffer {
    return createHmac('sha256', this.secret)
      .update(`${TICKET_DOMAIN}${roomId}|${side}`, 'utf8')
      .digest()
      .subarray(0, TICKET_BYTES);
  }
}
