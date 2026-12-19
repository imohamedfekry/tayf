export interface ClientToServerEvents {
  ping: () => void;
}

export interface ServerToClientEvents {
  pong: (payload: { message: string }) => void;
}
