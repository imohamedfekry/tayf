import { create } from 'zustand';
import { io, type Socket } from 'socket.io-client';
import {
  VOICE_COOLDOWN_MS,
  type ClientToServerEvents,
  type ServerToClientEvents,
} from '@tayf/shared';
import { ChatCrypto, type ChatRole } from '../crypto/chat-crypto';
import {
  createContactProof,
  derivePresenceTag,
  presenceDaySet,
  verifyContactProof,
  type ContactSeed,
} from '../crypto/contact-crypto';
import {
  createContactStore,
  type ContactRecord,
  type ContactStore,
} from '../contacts/contacts-db';
import {
  ContactPresenceManager,
  type PresenceSocket,
} from '../contacts/presence';
import { normalizeCountryCode, resolveCountry } from '../geo/country';
import {
  reduceKeepState,
  type KeepState,
} from '../contacts/keep-state';
import { reduceVoiceState, type VoiceEvent, type VoiceState } from './voice-state';
import { VoiceRecorder, VoiceRecorderError, type VoiceRecording } from './voice-recorder';
import {
  playIncomingMessageSound,
  playMatchSound,
  unlockMatchSound,
} from './match-sound';

type AppSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

/* How long a new search may wait for the country lookup before pairing. */
const PAIR_COUNTRY_WAIT_MS = 1500;

export type Status =
  | 'idle'
  | 'searching'
  | 'handshaking'
  | 'chatting'
  | 'reconnecting'
  | 'ended';
export type ChatMessage =
  | { id: string; kind: 'text'; from: 'me' | 'peer'; text: string }
  | { id: string; kind: 'voice'; from: 'me' | 'peer'; url: string; durationMs: number }
  | { id: string; kind: 'system'; from: 'system'; text: string };
export type VoiceDraft = VoiceRecording & { previewUrl: string };

type Session = {
  roomId: string;
  pairSide: ChatRole;
  cryptoRole: ChatRole | null;
  ticket: string;
  cryptoP: Promise<ChatCrypto>;
  ready: Promise<void>;
  resolve: () => void;
  reject: () => void;
  closed: boolean;
  messageCount: number;
  contactSeed: ContactSeed | null;
  proofSent: boolean;
  proofVerified: boolean;
  established: boolean;
  contactId?: string;
  contactTouched: boolean;
};

type PairPayload = {
  roomId: string;
  side: ChatRole;
  ticket: string;
  via?: 'contact';
  contactId?: string;
  peerCountry?: string | null;
};
type KeepOffer = { roomId: string; deadlineAt: number };
type PendingContactInvite = {
  inviteId: string;
  asTag: string;
  contactId?: string;
};

function startSession(pair: PairPayload): Session {
  let resolve!: () => void;
  let reject!: () => void;
  const ready = new Promise<void>((res, rej) => {
    resolve = res;
    reject = () => rej(new Error('closed'));
  });
  ready.catch(() => { });
  return {
    roomId: pair.roomId,
    pairSide: pair.side,
    cryptoRole: null,
    ticket: pair.ticket,
    cryptoP: ChatCrypto.create(),
    ready,
    resolve,
    reject,
    closed: false,
    messageCount: 0,
    contactSeed: null,
    proofSent: false,
    proofVerified: false,
    established: false,
    contactId: pair.contactId,
    contactTouched: false,
  };
}

function blobFromAudio(audio: Uint8Array, mime: string): Blob {
  const copy = new ArrayBuffer(audio.byteLength);
  new Uint8Array(copy).set(audio);
  return new Blob([copy], { type: mime });
}

function shouldPlayIncomingSound(): boolean {
  return (
    typeof document !== 'undefined' &&
    (document.visibilityState !== 'visible' || !document.hasFocus())
  );
}

function recorderErrorText(error: unknown): string {
  if (!(error instanceof VoiceRecorderError)) return 'تعذر تسجيل الرسالة الصوتية';
  if (error.code === 'permission-denied') return 'لم يتم السماح باستخدام الميكروفون';
  if (error.code === 'no-device') return 'لم يتم العثور على ميكروفون';
  if (error.code === 'empty-recording') return 'لم يلتقط التسجيل صوتًا؛ حاول مرة أخرى';
  return 'تسجيل الرسائل الصوتية غير مدعوم في هذا المتصفح';
}

type ChatState = {
  status: Status;
  fingerprint: string | null;
  peerCountry: string | null;
  messages: ChatMessage[];
  voiceState: VoiceState;
  recording: boolean;
  voicePreparing: boolean;
  voiceDraft: VoiceDraft | null;
  voiceCooldownUntil: number;
  keepState: KeepState;
  keepOffer: KeepOffer | null;
  contacts: ContactRecord[];
  onlineContactIds: ReadonlySet<string>;
  pendingContactInvite: PendingContactInvite | null;
  findPartner: () => void;
  send: (text: string) => Promise<boolean>;
  leave: () => void;
  skip: () => void;
  requestVoice: () => void;
  respondVoice: (accept: boolean) => void;
  startRecording: () => Promise<boolean>;
  stopRecordingForPreview: () => Promise<void>;
  sendVoiceDraft: () => Promise<boolean>;
  discardVoiceDraft: () => void;
  cancelRecording: () => Promise<void>;
  requestKeep: () => void;
  respondKeep: (accept: boolean) => void;
  inviteContact: (contactId: string) => Promise<void>;
  respondContactInvite: (accept: boolean) => void;
  typingFrom: string | null;
  voiceRecordingFrom: string | null;
  setTyping: (isTyping: boolean) => void;
  setVoiceRecording: (recording: boolean) => void;
};

export const useChat = create<ChatState>()((set, get) => {
  let socket: AppSocket | null = null;
  let session: Session | null = null;
  let pendingPair: PairPayload | null = null;
  const keepSessions = new Map<string, Session>();
  const keepTimers = new Map<string, ReturnType<typeof setTimeout>>();
  const settledKeepRooms = new Set<string>();
  let contactStore: ContactStore | null = null;
  let contactStorePromise: Promise<ContactStore> | null = null;
  let contacts: ContactRecord[] = [];
  let pendingContactId: string | null = null;
  let presenceManager: ContactPresenceManager | null = null;
  let recorder: VoiceRecorder | null = null;
  const stagedRecorders = new WeakSet<VoiceRecorder>();
  let lastVoiceSent = 0;
  const voiceUrls = new Set<string>();

  const addSystem = (text: string) =>
    set((state) => ({
      messages: [...state.messages, { id: crypto.randomUUID(), kind: 'system', from: 'system', text }],
    }));

  const addText = (from: 'me' | 'peer', text: string) =>
    set((state) => ({
      messages: [...state.messages, { id: crypto.randomUUID(), kind: 'text', from, text }],
    }));

  const addVoice = (from: 'me' | 'peer', audio: Uint8Array, mime: string, durationMs: number) => {
    const url = URL.createObjectURL(blobFromAudio(audio, mime));
    voiceUrls.add(url);
    set((state) => ({
      messages: [...state.messages, { id: crypto.randomUUID(), kind: 'voice', from, url, durationMs }],
    }));
  };

  const revokeVoiceUrls = () => {
    voiceUrls.forEach((url) => URL.revokeObjectURL(url));
    voiceUrls.clear();
  };

  const cancelActiveRecorder = () => {
    const active = recorder;
    recorder = null;
    if (!active) return;
    void active.cancel().catch(() => addSystem('تعذر إيقاف الميكروفون'));
  };

  const resetVoice = () => {
    cancelActiveRecorder();
    revokeVoiceUrls();
    lastVoiceSent = 0;
    set({
      voiceState: reduceVoiceState(get().voiceState, { type: 'chat_reset' }),
      recording: false,
      voicePreparing: false,
      voiceDraft: null,
      voiceCooldownUntil: 0,
    });
  };

  const closeSession = () => {
    const current = session;
    session = null;
    if (!current) return;
    if (keepSessions.has(current.roomId)) return;
    current.closed = true;
    current.reject();
    current.cryptoP
      .then((crypto) => {
        crypto.discardContactSeed();
        crypto.destroy();
      })
      .catch(() => { });
  };

  const disposeKeepSession = (roomId: string) => {
    settledKeepRooms.delete(roomId);
    const timer = keepTimers.get(roomId);
    if (timer !== undefined) clearTimeout(timer);
    keepTimers.delete(roomId);
    const kept = keepSessions.get(roomId);
    if (!kept) return;
    keepSessions.delete(roomId);
    kept.closed = true;
    kept.reject();
    kept.contactSeed = null;
    kept.cryptoP
      .then((crypto) => {
        crypto.discardContactSeed();
        crypto.destroy();
      })
      .catch(() => { });
  };

  const getContactStore = async (): Promise<ContactStore> => {
    if (contactStore) return contactStore;
    contactStorePromise ??= Promise.resolve().then(() => createContactStore());
    contactStore = await contactStorePromise;
    return contactStore;
  };

  const startContactPresence = async (current: AppSocket) => {
    try {
      await publishContacts();
      if (!presenceManager) {
        const presenceSocket: PresenceSocket = {
          get connected() {
            return current.connected;
          },
          emit: (event, payload) => current.emit(event, payload),
          on: (event, listener) => {
            if (event === 'connect') {
              current.on('connect', listener as () => void);
            } else if (event === 'presence') {
              current.on(
                'presence',
                listener as (payload: { online: string[] }) => void,
              );
            } else {
              current.on(
                'presence_update',
                listener as (payload: { tag: string; online: boolean }) => void,
              );
            }
          },
          off: (event, listener) => {
            if (event === 'connect') {
              current.off('connect', listener as () => void);
            } else if (event === 'presence') {
              current.off(
                'presence',
                listener as (payload: { online: string[] }) => void,
              );
            } else {
              current.off(
                'presence_update',
                listener as (payload: { tag: string; online: boolean }) => void,
              );
            }
          },
        };
        presenceManager = new ContactPresenceManager(presenceSocket, {
          onChange: (onlineContactIds) => set({ onlineContactIds }),
          onError: () => addSystem('تعذر تحديث حالة جهات الاتصال'),
        });
      } else {
        presenceManager.updateContacts(contacts);
      }
      if (current.connected) presenceManager.start(contacts);
    } catch {
      addSystem('تعذر تحميل جهات الاتصال على هذا الجهاز');
    }
  };

  const publishContacts = async () => {
    const store = await getContactStore();
    await store.pruneExpired();
    contacts = await store.list();
    set({ contacts });
    presenceManager?.updateContacts(contacts);
  };

  const findContactByPeerTag = async (tag: string): Promise<string | undefined> => {
    const days = presenceDaySet(Date.now());
    for (const contact of contacts) {
      const peerRole: ChatRole = contact.myRole === 0 ? 1 : 0;
      for (const day of days) {
        if ((await derivePresenceTag(contact.seed, peerRole, day)) === tag) {
          return contact.id;
        }
      }
    }
    return undefined;
  };

  const touchContact = async (contactId: string) => {
    try {
      const store = await getContactStore();
      await store.touch(contactId);
      contacts = await store.list();
      set({ contacts });
      presenceManager?.updateContacts(contacts);
    } catch {
      addSystem('تعذر تحديث جهة الاتصال على هذا الجهاز');
    }
  };

  const keepSessionFor = (roomId: string): Session | null => {
    const current =
      session?.roomId === roomId
        ? session
        : keepSessions.get(roomId) ?? null;
    if (current && session === current) session = null;
    if (current) keepSessions.set(roomId, current);
    return current;
  };

  const sessionFor = (roomId: string): Session | null =>
    session?.roomId === roomId ? session : keepSessions.get(roomId) ?? null;

  const sendContactProof = async (roomId: string) => {
    const current = sessionFor(roomId);
    if (!current || current.closed || current.proofSent || !socket) return;
    try {
      await current.ready;
      const crypto = await current.cryptoP;
      const ownerRole = current.cryptoRole;
      if (ownerRole === null) throw new Error('contact proof role unavailable');
      current.contactSeed ??= crypto.takeContactSeed();
      const proof = await createContactProof(
        current.contactSeed,
        ownerRole,
        crypto.transcript,
      );
      const encrypted = await crypto.encryptProof(proof);
      if (current.closed || sessionFor(roomId) !== current) return;
      socket.emit('contact_proof', { roomId, ...encrypted });
      current.proofSent = true;
    } catch {
      addSystem('تعذر إثبات جهة الاتصال المشفرة');
    }
  };

  const handleContactProof = async (
    roomId: string,
    message: { iv: ArrayBuffer | Uint8Array; ct: ArrayBuffer | Uint8Array; n: number },
  ) => {
    const current = sessionFor(roomId);
    if (!current || current.closed || current.proofVerified) return;
    try {
      await current.ready;
      const crypto = await current.cryptoP;
      const ownerRole = current.cryptoRole;
      if (ownerRole === null) throw new Error('contact proof role unavailable');
      const proof = await crypto.decryptProof(message);
      current.contactSeed ??= crypto.takeContactSeed();
      const valid = await verifyContactProof(
        current.contactSeed,
        ownerRole === 0 ? 1 : 0,
        crypto.transcript,
        proof,
      );
      if (!valid) {
        addSystem('تعذر التحقق من إثبات جهة الاتصال');
        return;
      }
      const store = await getContactStore();
      await store.add({
        seed: current.contactSeed,
        myRole: ownerRole,
      });
      current.proofVerified = true;
      contacts = await store.list();
      set({ contacts });
      presenceManager?.updateContacts(contacts);
      addSystem('تم حفظ جهة الاتصال على هذا الجهاز');
      settledKeepRooms.add(roomId);
      if (!get().keepOffer || get().keepOffer?.roomId === roomId) {
        set({ keepOffer: null, keepState: { kind: 'hidden' } });
      }
    } catch {
      addSystem('تعذر حفظ جهة الاتصال على هذا الجهاز');
      if (!get().keepOffer || get().keepOffer?.roomId === roomId) {
        set({ keepOffer: null, keepState: { kind: 'hidden' } });
      }
    }
  };

  const failSession = (current: Session, text: string) => {
    if (current.closed) return;
    closeSession();
    resetVoice();
    socket?.emit('leave');
    addSystem(text);
    set({ status: 'ended', fingerprint: null });
  };

  const transmitVoice = async (current: Session, recording: VoiceRecording) => {
    if (
      current.closed ||
      session !== current ||
      !socket ||
      get().status !== 'chatting' ||
      get().voiceState !== 'open'
    ) {
      return false;
    }
    if (!recording.audio.length) return false;
    if (Date.now() - lastVoiceSent < VOICE_COOLDOWN_MS) {
      addSystem('انتظر قليلًا قبل إرسال رسالة صوتية أخرى');
      return false;
    }

    const crypto = await current.cryptoP;
    const message = await crypto.encryptVoice(recording.audio, recording.mime);
    if (current.closed || session !== current) return false;
    socket.emit('voice', message);
    lastVoiceSent = Date.now();
    set({ voiceCooldownUntil: lastVoiceSent + VOICE_COOLDOWN_MS });
    addVoice('me', recording.audio, recording.mime, recording.durationMs);
    return true;
  };

  const stageRecording = async (
    active: VoiceRecorder,
    current: Session,
    recordingPromise: Promise<VoiceRecording>,
  ) => {
    if (stagedRecorders.has(active)) return;
    stagedRecorders.add(active);
    if (recorder === active) recorder = null;
    if (current.closed || session !== current) return;
    set({
      recording: false,
      voicePreparing: true,
    });
    try {
      const recording = await recordingPromise;
      if (current.closed || session !== current) return;
      if (get().status !== 'chatting' || get().voiceState !== 'open') {
        set({ voicePreparing: false });
        return;
      }
      if (!recording.audio.length) {
        set({ voicePreparing: false });
        addSystem('لم يلتقط التسجيل صوتًا؛ حاول مرة أخرى');
        return;
      }
      const previewUrl = URL.createObjectURL(
        blobFromAudio(recording.audio, recording.mime),
      );
      voiceUrls.add(previewUrl);
      set({
        voicePreparing: false,
        voiceDraft: { ...recording, previewUrl },
      });
    } catch (error) {
      if (current.closed || session !== current) return;
      set({
        recording: false,
        voicePreparing: false,
      });
      addSystem(recorderErrorText(error));
    }
  };

  const ensureSocket = (): AppSocket => {
    if (socket) return socket;
    const current: AppSocket = io(process.env.NEXT_PUBLIC_SERVER_URL!, {
      transports: ['websocket'],
      autoConnect: false,
    });

    current.on('waiting', () => set({ status: 'searching' }));

    current.on('connect', () => {
      void startContactPresence(current);
      void resolveCountry().then((country) => {
        if (country && current.connected) current.emit('geo_set', { country });
      });
      if (get().status === 'reconnecting') {
        const pair = session && !session.closed
          ? {
            roomId: session.roomId,
            side: session.pairSide,
            ticket: session.ticket,
          }
          : pendingPair;
        if (pair) {
          pendingPair = pair;
          current.emit('pair_attach', pair);
        }
      }
    });

    current.on('pair_attached', ({ roomId, peerCountry }) => {
      const pair = pendingPair;
      if (!pair || pair.roomId !== roomId) return;
      pendingPair = null;
      const country =
        normalizeCountryCode(peerCountry) ??
        normalizeCountryCode(pair.peerCountry);
      if (session?.roomId === roomId && !session.closed) {
        const active = session;
        if (active.established) {
          set({
            status: 'chatting',
            ...(country ? { peerCountry: country } : {}),
          });
          return;
        }
        active.cryptoP
          .then((crypto) => {
            if (!active.closed) current.emit('key_exchange', { pub: crypto.publicKey });
          })
          .catch(() => failSession(active, 'تعذر استعادة التشفير'));
        set({
          status: 'handshaking',
          ...(country ? { peerCountry: country } : {}),
        });
        return;
      }
      const next = startSession(pair);
      session = next;
      set({
        status: 'handshaking',
        fingerprint: null,
        ...(country ? { peerCountry: country } : {}),
      });
      next.cryptoP
        .then((crypto) => {
          if (!next.closed) current.emit('key_exchange', { pub: crypto.publicKey });
        })
        .catch(() => failSession(next, 'تعذر بدء التشفير'));
    });

    current.on('partner_found', (pair) => {
      playMatchSound();
      if (session?.established) keepSessionFor(session.roomId);
      closeSession();
      resetVoice();
      const withContact =
        pair.via === 'contact'
          ? { ...pair, contactId: pendingContactId ?? undefined }
          : pair;
      pendingContactId = null;
      pendingPair = withContact;
      set({
        status: 'handshaking',
        fingerprint: null,
        peerCountry: normalizeCountryCode(pair.peerCountry),
        // إخفاء تأكيد حفظ جهة الاتصال من محادثة سابقة عند بدء محادثة جديدة
        ...(get().keepOffer === null && get().keepState.kind === 'confirmed'
          ? { keepState: { kind: 'hidden' as const } }
          : {}),
      });
      current.emit('pair_attach', {
        roomId: withContact.roomId,
        side: withContact.side,
        ticket: withContact.ticket,
      });
    });

    current.on('pair_invalid', () => {
      pendingPair = null;
      closeSession();
      addSystem('تعذر استعادة المحادثة الآمنة');
      set({ status: 'ended', fingerprint: null });
    });

    current.on('key_exchange', async ({ pub }) => {
      const active = session;
      if (!active || active.established) return;
      try {
        const crypto = await active.cryptoP;
        const fingerprint = await crypto.establish(pub);
        if (active.closed) return;
        active.cryptoRole = crypto.myRole;
        active.established = true;
        active.resolve();
        set({ status: 'chatting', fingerprint });
        if (active.contactId && !active.contactTouched) {
          active.contactTouched = true;
          void touchContact(active.contactId);
        }
      } catch {
        failSession(active, 'فشل تأسيس التشفير');
      }
    });

    current.on('message', async (message) => {
      const active = session;
      if (!active) return;
      try {
        await active.ready;
        const crypto = await active.cryptoP;
        const text = await crypto.decryptText(message);
        if (!active.closed) {
          active.messageCount += 1;
          set({
            // وصلت رسالة = توقف الطرف الآخر عن الكتابة بالفعل
            typingFrom: null,
            keepState: reduceKeepState(
              get().keepState,
              { type: 'chat_progress', decryptedMessages: active.messageCount },
            ),
          });
          addText('peer', text);
          if (shouldPlayIncomingSound()) playIncomingMessageSound();
        }
      } catch {
        if (!active.closed) addSystem('وصلتك رسالة لا يمكن فتحها');
      }
    });

    current.on('keep_available', ({ roomId, deadlineAt }) => {
      const kept = keepSessionFor(roomId);
      if (!kept) return;
      // جهة الاتصال محفوظة بالفعل لهذه المحادثة: لا نعرض عرض "البقاء على تواصل" مجددًا
      if (settledKeepRooms.has(roomId) || kept.proofVerified) {
        settledKeepRooms.delete(roomId);
        disposeKeepSession(roomId);
        if (!get().keepOffer && get().keepState.kind === 'confirmed') {
          set({ keepState: { kind: 'hidden' } });
        }
        return;
      }
      const reduced = reduceKeepState(
        get().keepState,
        {
          type: 'chat_ended',
          deadlineAt,
          decryptedMessages: kept.messageCount,
        },
      );
      // السيرفر هو المرجع: لا يرسل keep_available إلا إذا كانت نافذة الـ15 دقيقة مفتوحة فعلًا
      const nextState =
        reduced.kind === 'hidden'
          ? ({ kind: 'available', deadlineAt } as const)
          : reduced;
      if (nextState.kind === 'expired') {
        disposeKeepSession(roomId);
        set({ keepState: nextState, keepOffer: null });
        return;
      }
      set({ keepState: nextState, keepOffer: { roomId, deadlineAt } });
      const timer = setTimeout(() => {
        disposeKeepSession(roomId);
        if (get().keepOffer?.roomId === roomId) {
          set({
            keepOffer: null,
            keepState: reduceKeepState(nextState, {
              type: 'window_expired',
              now: Date.now(),
            }),
          });
        }
      }, Math.max(0, deadlineAt - Date.now()));
      keepTimers.set(roomId, timer);
    });

    current.on('keep_requested', ({ roomId }) => {
      const offer = get().keepOffer;
      if (offer?.roomId !== roomId && session?.roomId !== roomId) return;
      if (session?.roomId === roomId && get().keepState.kind === 'hidden') {
        set({
          keepState: {
            kind: 'incoming',
            deadlineAt: Number.POSITIVE_INFINITY,
          },
        });
        return;
      }
      set({
        keepState: reduceKeepState(get().keepState, { type: 'request_received' }),
      });
    });

    current.on('keep_confirmed', ({ roomId }) => {
      const kept = sessionFor(roomId);
      if (!kept) return;
      set({
        keepState: reduceKeepState(get().keepState, { type: 'request_confirmed' }),
      });
      void sendContactProof(roomId);
    });

    current.on('keep_declined', ({ roomId }) => {
      if (session?.roomId !== roomId && get().keepOffer?.roomId !== roomId) return;
      set({
        keepState: reduceKeepState(get().keepState, { type: 'request_declined' }),
      });
    });

    current.on('keep_unavailable', ({ roomId }) => {
      if (session?.roomId === roomId) {
        if (get().status === 'chatting') {
          addSystem('دعوة حفظ جهة الاتصال غير متاحة الآن');
          set({
            keepState: { kind: 'available', deadlineAt: Number.POSITIVE_INFINITY },
          });
        } else {
          closeSession();
          const offer = get().keepOffer;
          if (!offer || offer.roomId === roomId) {
            set({ keepOffer: null, keepState: { kind: 'hidden' } });
          }
        }
        return;
      }
      disposeKeepSession(roomId);
      if (get().keepOffer?.roomId === roomId) {
        set({ keepOffer: null, keepState: { kind: 'expired' } });
      } else if (
        !get().keepOffer &&
        (get().keepState.kind === 'available' ||
          get().keepState.kind === 'requesting' ||
          get().keepState.kind === 'incoming' ||
          get().keepState.kind === 'confirmed')
      ) {
        set({ keepState: { kind: 'hidden' } });
      }
    });

    current.on('contact_proof', ({ roomId, ...message }) => {
      void handleContactProof(roomId, message);
    });

    current.on('contact_invited', (invite) => {
      set({ pendingContactInvite: invite });
      void findContactByPeerTag(invite.asTag)
        .then((contactId) => {
          const currentInvite = get().pendingContactInvite;
          if (currentInvite?.inviteId === invite.inviteId && contactId) {
            set({ pendingContactInvite: { ...currentInvite, contactId } });
          }
        })
        .catch(() => addSystem('تعذر مطابقة دعوة جهة الاتصال'));
    });

    current.on('contact_declined', () => {
      pendingContactId = null;
      addSystem('لم يقبل الطرف الآخر دعوة المحادثة');
    });

    current.on('contact_unavailable', () => {
      pendingContactId = null;
      addSystem('جهة الاتصال غير متاحة الآن');
    });

    current.on('typing', ({ fromSocketId, isTyping }) => {
      if (session?.roomId && !session.closed) {
        set({ typingFrom: isTyping ? fromSocketId : null });
      }
    });

    current.on('voice_recording', ({ fromSocketId, recording }) => {
      if (session?.roomId && !session.closed) {
        set({ voiceRecordingFrom: recording ? fromSocketId : null });
      }
    });

    current.on('voice_requested', () => {
      if (get().status === 'chatting') {
        set({ voiceState: reduceVoiceState(get().voiceState, { type: 'voice_requested' }) });
      }
    });

    current.on('voice_unlocked', () => {
      if (get().status === 'chatting') {
        set({ voiceState: reduceVoiceState(get().voiceState, { type: 'voice_unlocked' }) });
      }
    });

    current.on('voice_declined', () => {
      if (get().status === 'chatting') {
        set({ voiceState: reduceVoiceState(get().voiceState, { type: 'voice_declined' }) });
      }
    });

    current.on('voice', async (message) => {
      const active = session;
      if (!active || get().status !== 'chatting') return;
      try {
        await active.ready;
        const crypto = await active.cryptoP;
        const opened = await crypto.decryptVoice(message);
        if (!active.closed) {
          addVoice('peer', opened.audio, opened.mime, 0);
          if (shouldPlayIncomingSound()) playIncomingMessageSound();
        }
      } catch {
        if (!active.closed) addSystem('تعذر فتح رسالة صوتية');
      }
    });

    current.on('partner_disconnected', ({ roomId }) => {
      if (!session || session.roomId !== roomId || get().status === 'ended') return;
      // الريفريش بيضيّع المفاتيح من الذاكرة، فمحدش بيرجع لنفس الشات
      closeSession();
      resetVoice();
      socket?.emit('leave');
      addSystem('الطرف التاني غادر الشات');
      const offer = get().keepOffer;
      const keepOtherOffer = offer !== null && offer.roomId !== roomId;
      set({
        status: 'ended',
        fingerprint: null,
        ...(keepOtherOffer
          ? {}
          : { keepOffer: null, keepState: { kind: 'hidden' as const } }),
      });
    });

    current.on('partner_reconnected', ({ roomId }) => {
      if (session?.roomId !== roomId || get().status !== 'reconnecting') return;
      set({ status: 'chatting' });
      addSystem('عاد الطرف الآخر إلى المحادثة');
    });

    current.on('partner_left', (payload) => {
      const wasActive = get().status !== 'ended';
      resetVoice();
      if (!wasActive) return;
      if (payload?.reason === 'disconnect-timeout') {
        const endedRoomId = session?.roomId;
        closeSession();
        addSystem('انتهت المحادثة لأن الطرف الآخر لم يعد متصلًا');
        const offer = get().keepOffer;
        const keepOtherOffer =
          offer !== null && offer.roomId !== endedRoomId;
        set({
          status: 'ended',
          fingerprint: null,
          ...(keepOtherOffer
            ? {}
            : { keepOffer: null, keepState: { kind: 'hidden' as const } }),
        });
        return;
      }
      addSystem('الطرف التاني غادر الشات');
      set({ status: 'ended', fingerprint: null });
    });

    current.on('disconnect', () => {
      const wasActive = get().status !== 'idle' && get().status !== 'ended';
      presenceManager?.stop();
      for (const roomId of keepSessions.keys()) disposeKeepSession(roomId);
      resetVoice();
      if (!wasActive) return;
      if ((session && !session.closed) || pendingPair) {
        addSystem('انقطع الاتصال، جارٍ محاولة استعادة المحادثة');
        set({ status: 'reconnecting' });
      } else {
        closeSession();
        addSystem('انقطع الاتصال بالسيرفر');
        set({
          status: 'ended',
          fingerprint: null,
          keepOffer: null,
          keepState: { kind: 'hidden' },
        });
      }
    });

    current.on('connect_error', () => {
      const wasActive = get().status !== 'ended';
      presenceManager?.stop();
      resetVoice();
      if (!wasActive) return;
      if ((session && !session.closed) || pendingPair) {
        set({ status: 'reconnecting' });
      } else {
        closeSession();
        addSystem('تعذر الاتصال بالسيرفر');
        set({
          status: 'ended',
          fingerprint: null,
          keepOffer: null,
          keepState: { kind: 'hidden' },
        });
      }
    });

    socket = current;
    return current;
  };

  return {
    status: 'idle',
    fingerprint: null,
    peerCountry: null,
    messages: [],
    voiceState: 'locked',
    recording: false,
    voicePreparing: false,
    voiceDraft: null,
    voiceCooldownUntil: 0,
    keepState: { kind: 'hidden' },
    keepOffer: null,
    contacts: [],
    onlineContactIds: new Set<string>(),
    pendingContactInvite: null,
    typingFrom: null,
    voiceRecordingFrom: null,

    findPartner: () => {
      const status = get().status;
      if (
        status === 'searching' ||
        status === 'handshaking' ||
        status === 'chatting' ||
        status === 'reconnecting'
      ) return;
      unlockMatchSound();
      const current = ensureSocket();
      closeSession();
      resetVoice();
      const activeOffer = get().keepOffer;
      const keepInProgress =
        get().keepState.kind === 'requesting' ||
        get().keepState.kind === 'incoming' ||
        get().keepState.kind === 'confirmed';
      set({
        status: 'searching',
        fingerprint: null,
        peerCountry: null,
        messages: [],
        // لا توريث حالة "بقاء" من محادثة انتهت إلى محادثة جديدة
        ...(activeOffer || keepInProgress
          ? {}
          : { keepState: { kind: 'hidden' as const } }),
      });
      // Announce the country before asking for a partner, so the peer
      // receives it with partner_found.
      const waitCountry = new Promise<null>((resolve) => {
        setTimeout(() => resolve(null), PAIR_COUNTRY_WAIT_MS);
      });
      void Promise.race([resolveCountry(), waitCountry]).then((country) => {
        if (country) {
          if (current.connected) current.emit('geo_set', { country });
          else {
            current.once('connect', () => current.emit('geo_set', { country }));
          }
        }
        if (current.connected) {
          current.emit('find_partner');
        } else {
          current.once('connect', () => current.emit('find_partner'));
          current.connect();
        }
      });
    },

    send: async (text) => {
      const active = session;
      const trimmed = text.trim();
      if (!active || !socket || get().status !== 'chatting' || !trimmed) return false;
      try {
        const crypto = await active.cryptoP;
        const message = await crypto.encryptText(trimmed);
        if (active.closed) return false;
        socket.emit('message', message);
        active.messageCount += 1;
        set({
          keepState: reduceKeepState(
            get().keepState,
            { type: 'chat_progress', decryptedMessages: active.messageCount },
          ),
        });
        addText('me', trimmed);
        return true;
      } catch {
        addSystem('تعذر إرسال الرسالة');
        return false;
      }
    },

    leave: () => {
      if (session) keepSessionFor(session.roomId);
      socket?.emit('leave');
      resetVoice();
      set({ status: 'ended', fingerprint: null });
    },

    skip: () => {
      get().leave();
      get().findPartner();
    },

    requestVoice: () => {
      if (get().status !== 'chatting' || get().voiceState !== 'locked') return;
      set({ voiceState: reduceVoiceState(get().voiceState, { type: 'local_request' }) });
      socket?.emit('voice_request');
    },

    respondVoice: (accept) => {
      if (get().status !== 'chatting' || get().voiceState !== 'incoming') return;
      const event: VoiceEvent = accept ? { type: 'local_accept' } : { type: 'local_decline' };
      set({ voiceState: reduceVoiceState(get().voiceState, event) });
      socket?.emit('voice_respond', { accept });
    },

    startRecording: async () => {
      const active = session;
      if (
        !active ||
        get().status !== 'chatting' ||
        get().voiceState !== 'open' ||
        get().recording ||
        get().voicePreparing ||
        get().voiceDraft !== null ||
        recorder ||
        Date.now() < get().voiceCooldownUntil
      ) {
        return false;
      }

      let nextRecorder!: VoiceRecorder;
      nextRecorder = new VoiceRecorder((recording) => {
        void stageRecording(nextRecorder, active, recording);
      });
      recorder = nextRecorder;
      set({ recording: true });
      get().setVoiceRecording(true);
      try {
        await nextRecorder.start();
        if (
          recorder !== nextRecorder ||
          active.closed ||
          session !== active ||
          get().status !== 'chatting'
        ) {
          await nextRecorder.cancel();
          if (recorder === nextRecorder) {
            recorder = null;
            set({ recording: false });
          }
          return false;
        }
        return true;
      } catch (error) {
        if (recorder === nextRecorder) {
          recorder = null;
          set({ recording: false });
          if (!active.closed) addSystem(recorderErrorText(error));
        }
        return false;
      }
    },

    stopRecordingForPreview: async () => {
      const active = session;
      const currentRecorder = recorder;
      if (!active || !currentRecorder || !get().recording) return;
      get().setVoiceRecording(false);
      await stageRecording(currentRecorder, active, currentRecorder.stop());
    },

    sendVoiceDraft: async () => {
      const active = session;
      const draft = get().voiceDraft;
      if (!active || !draft) return false;
      try {
        const sent = await transmitVoice(active, draft);
        if (!sent) return false;
        URL.revokeObjectURL(draft.previewUrl);
        voiceUrls.delete(draft.previewUrl);
        if (get().voiceDraft === draft) set({ voiceDraft: null });
        return true;
      } catch {
        if (!active.closed) addSystem('تعذر إرسال الرسالة الصوتية');
        return false;
      }
    },

    discardVoiceDraft: () => {
      const draft = get().voiceDraft;
      if (!draft) return;
      URL.revokeObjectURL(draft.previewUrl);
      voiceUrls.delete(draft.previewUrl);
      set({ voiceDraft: null });
      get().setVoiceRecording(false);
    },

    cancelRecording: async () => {
      const currentRecorder = recorder;
      recorder = null;
      set({ recording: false });
      get().setVoiceRecording(false);
      if (currentRecorder) {
        try {
          await currentRecorder.cancel();
        } catch {
          addSystem('تعذر إيقاف الميكروفون');
        }
      }
    },

    requestKeep: () => {
      const { keepOffer, keepState } = get();
      const active = session && !session.closed ? session : null;
      const roomId = keepOffer?.roomId ?? active?.roomId;
      if (
        !roomId ||
        keepState.kind !== 'available' ||
        (keepOffer && keepOffer.deadlineAt <= Date.now()) ||
        (!keepOffer && active?.roomId !== roomId) ||
        !socket?.connected
      ) {
        return;
      }
      set({
        keepState: reduceKeepState(keepState, { type: 'request_sent' }),
      });
      socket.emit('keep_request', { roomId });
    },

    respondKeep: (accept) => {
      const { keepOffer, keepState } = get();
      const active = session && !session.closed ? session : null;
      const roomId = keepOffer?.roomId ?? active?.roomId;
      if (
        !roomId ||
        keepState.kind !== 'incoming' ||
        (keepOffer && keepOffer.deadlineAt <= Date.now()) ||
        (!keepOffer && active?.roomId !== roomId) ||
        !socket?.connected
      ) {
        return;
      }
      if (!accept) {
        set({
          keepState: reduceKeepState(keepState, { type: 'decline_sent' }),
        });
      }
      socket.emit('keep_respond', { roomId, accept });
    },

    inviteContact: async (contactId) => {
      const contact = contacts.find(({ id }) => id === contactId);
      if (!contact || !socket?.connected) return;
      if (!get().onlineContactIds.has(contactId)) {
        addSystem('جهة الاتصال غير متاحة الآن');
        return;
      }
      try {
        const day = Math.floor(Date.now() / 86_400_000);
        const toTag = await derivePresenceTag(
          contact.seed,
          contact.myRole === 0 ? 1 : 0,
          day,
        );
        const asTag = await derivePresenceTag(contact.seed, contact.myRole, day);
        pendingContactId = contactId;
        socket.emit('contact_invite', { toTag, asTag });
      } catch {
        addSystem('تعذر إرسال دعوة المحادثة');
      }
    },

    respondContactInvite: (accept) => {
      const invite = get().pendingContactInvite;
      if (!invite || !socket?.connected) return;
      socket.emit('contact_respond', { inviteId: invite.inviteId, accept });
      pendingContactId = accept ? invite.contactId ?? null : null;
      set({ pendingContactInvite: null });
    },

    setTyping: (isTyping) => {
      const active = session;
      if (!active || !socket || get().status !== 'chatting') return;
      socket.emit('typing', { roomId: active.roomId, isTyping });
    },

    setVoiceRecording: (recording) => {
      const active = session;
      if (!active || !socket || get().status !== 'chatting') return;
      socket.emit('voice_recording', { roomId: active.roomId, recording });
    },
  };
});
