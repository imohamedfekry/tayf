import { create } from 'zustand';
import { io, type Socket } from 'socket.io-client';
import type { ClientToServerEvents, ServerToClientEvents } from '@tayf/shared';
import { ChatCrypto } from '../crypto/chat-crypto';

type AppSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

export type Status = 'idle' | 'searching' | 'handshaking' | 'chatting' | 'ended';
export type ChatMessage = { id: string; from: 'me' | 'peer' | 'system'; text: string };

type Session = {
  cryptoP: Promise<ChatCrypto>;
  ready: Promise<void>;            // بيتحقق لما التشفير يتأسس
  resolve: () => void;
  reject: () => void;
  closed: boolean;
};

function startSession(): Session {
  let resolve!: () => void;
  let reject!: () => void;
  const ready = new Promise<void>((res, rej) => {
    resolve = res;
    reject = () => rej(new Error('closed'));
  });
  ready.catch(() => {});
  return { cryptoP: ChatCrypto.create(), ready, resolve, reject, closed: false };
}

type ChatState = {
  status: Status;
  fingerprint: string | null;
  messages: ChatMessage[];
  findPartner: () => void;
  send: (text: string) => Promise<boolean>;
  leave: () => void;
  skip: () => void;
};

export const useChat = create<ChatState>()((set, get) => {
  let socket: AppSocket | null = null;
  let session: Session | null = null;

  const addMsg = (from: ChatMessage['from'], text: string) =>
    set((s) => ({ messages: [...s.messages, { id: crypto.randomUUID(), from, text }] }));

  const closeSession = () => {
    const s = session;
    session = null;
    if (!s) return;
    s.closed = true;
    s.reject();
    s.cryptoP.then((c) => c.destroy()).catch(() => {});
  };

  const fail = (sess: Session, text: string) => {
    if (sess.closed) return;
    closeSession();
    socket?.emit('leave');
    addMsg('system', text);
    set({ status: 'ended' });
  };

  const ensureSocket = (): AppSocket => {
    if (socket) return socket;
    const s: AppSocket = io(process.env.NEXT_PUBLIC_SERVER_URL!, {
      transports: ['websocket'],
      autoConnect: false,
    });

    s.on('waiting', () => set({ status: 'searching' }));

    s.on('partner_found', () => {
      closeSession();
      const sess = startSession();
      session = sess;
      set({ status: 'handshaking', fingerprint: null });
      sess.cryptoP
        .then((c) => {
          if (!sess.closed) s.emit('key_exchange', { pub: c.publicKey });
        })
        .catch(() => fail(sess, 'تعذر بدء التشفير'));
    });

    s.on('key_exchange', async ({ pub }) => {
      const sess = session;
      if (!sess) return;
      try {
        const c = await sess.cryptoP;
        const fp = await c.establish(pub);
        if (sess.closed) return;
        sess.resolve();
        set({ status: 'chatting', fingerprint: fp });
      } catch {
        fail(sess, 'فشل تأسيس التشفير');
      }
    });

    s.on('message', async (m) => {
      const sess = session;
      if (!sess) return;
      try {
        await sess.ready;                    // لو وصلتك رسالة قبل ما التشفير يخلص
        const c = await sess.cryptoP;
        const text = await c.decryptText(m);
        if (!sess.closed) addMsg('peer', text);
      } catch {
        if (!sess.closed) addMsg('system', 'وصلتك رسالة لا يمكن فتحها');
      }
    });

    s.on('partner_left', () => {
      closeSession();
      addMsg('system', 'الطرف التاني غادر الشات');
      set({ status: 'ended' });
    });

    s.on('disconnect', () => {
      if (get().status === 'idle' || get().status === 'ended') return;
      closeSession();
      addMsg('system', 'انقطع الاتصال بالسيرفر');
      set({ status: 'ended' });
    });

    s.on('connect_error', () => {
      closeSession();
      addMsg('system', 'تعذر الاتصال بالسيرفر');
      set({ status: 'ended' });
    });

    socket = s;
    return s;
  };

  return {
    status: 'idle',
    fingerprint: null,
    messages: [],

    findPartner: () => {
      const st = get().status;
      if (st === 'searching' || st === 'handshaking' || st === 'chatting') return;
      const s = ensureSocket();
      closeSession();
      set({ status: 'searching', fingerprint: null, messages: [] });
      if (s.connected) {
        s.emit('find_partner');
      } else {
        s.once('connect', () => s.emit('find_partner'));
        s.connect();
      }
    },

    send: async (text) => {
      const sess = session;
      const t = text.trim();
      if (!sess || !socket || get().status !== 'chatting' || !t) return false;
      try {
        const c = await sess.cryptoP;
        const m = await c.encryptText(t);
        if (sess.closed) return false;
        socket.emit('message', m);
        addMsg('me', t);
        return true;
      } catch {
        addMsg('system', 'تعذر إرسال الرسالة');
        return false;
      }
    },

    leave: () => {
      socket?.emit('leave');
      closeSession();
      set({ status: 'ended' });
    },

    skip: () => {
      get().leave();
      get().findPartner();
    },
  };
});