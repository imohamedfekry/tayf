export interface ClientToServerEvents {
  ping: () => void;
}

export interface ServerToClientEvents {
  pong: (payload: { message: string }) => void;
}
export interface ClientToServerEvents {
  ping: () => void;
  find_partner: () => void;
  leave: () => void;
  // ...voice الموجودة
}

export interface ServerToClientEvents {
  pong: (payload: { message: string }) => void;
  waiting: () => void;
  partner_found: (p: { roomId: string }) => void;
  partner_left: () => void;
  // ...voice الموجودة
}