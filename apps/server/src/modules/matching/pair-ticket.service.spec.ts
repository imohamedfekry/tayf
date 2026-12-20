import { describe, expect, it } from 'vitest';
import { PairTicketService } from './pair-ticket.service.js';

describe('PairTicketService', () => {
  const tickets = new PairTicketService('a'.repeat(32));

  it('creates a compact ticket bound to room and pair side', () => {
    const side0 = tickets.create('room-a', 0);
    const side1 = tickets.create('room-a', 1);
    expect(side0).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(tickets.verify('room-a', 0, side0)).toBe(true);
    expect(tickets.verify('room-a', 1, side0)).toBe(false);
    expect(tickets.verify('room-a', 1, side1)).toBe(true);
    expect(tickets.verify('room-b', 0, side0)).toBe(false);
  });

  it('rejects malformed or forged tickets', () => {
    const ticket = tickets.create('room-a', 0);
    const forged = `${ticket[0] === 'A' ? 'B' : 'A'}${ticket.slice(1)}`;
    expect(tickets.verify('room-a', 0, '')).toBe(false);
    expect(tickets.verify('room-a', 0, 'not-a-ticket')).toBe(false);
    expect(tickets.verify('room-a', 0, forged)).toBe(false);
    expect(() => new PairTicketService('short')).toThrow(
      'PAIR_TICKET_SECRET must be at least 32 bytes',
    );
  });
});
