import { create } from 'zustand';
import { io, type Socket } from 'socket.io-client';
import { VOICE_COOLDOWN_MS, type ClientToServerEvents, type ServerToClientEvents } from '@tayf/shared';
import { ChatCrypto } from '../crypto/chat-crypto';
import { reduceVoiceState, type VoiceEvent, type VoiceState } from './voice-state';
import { VoiceRecorder, VoiceRecorderError, type VoiceRecording } from './voice-recorder';
import {
  playIncomingMessageSound,
  playMatchSound,
  unlockMatchSound,
} from './match-sound';

type AppSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

export type Status = 'idle' | 'searching' | 'handshaking' | 'chatting' | 'ended';
export type ChatMessage =
  | { id: string; kind: 'text'; from: 'me' | 'peer'; text: string }
  | { id: string; kind: 'voice'; from: 'me' | 'peer'; url: string; durationMs: number }
  | { id: string; kind: 'system'; from: 'system'; text: string };
export type VoiceDraft = VoiceRecording & { previewUrl: string };

type Session = {
  cryptoP: Promise<ChatCrypto>;
  ready: Promise<void>;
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
  messages: ChatMessage[];
  voiceState: VoiceState;
  recording: boolean;
  voicePreparing: boolean;
  voiceDraft: VoiceDraft | null;
  voiceCooldownUntil: number;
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
};

export const useChat = create<ChatState>()((set, get) => {
  let socket: AppSocket | null = null;
  let session: Session | null = null;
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
    current.closed = true;
    current.reject();
    current.cryptoP.then((crypto) => crypto.destroy()).catch(() => {});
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

    current.on('partner_found', () => {
      playMatchSound();
      closeSession();
      resetVoice();
      const next = startSession();
      session = next;
      set({ status: 'handshaking', fingerprint: null });
      next.cryptoP
        .then((crypto) => {
          if (!next.closed) current.emit('key_exchange', { pub: crypto.publicKey });
        })
        .catch(() => failSession(next, 'تعذر بدء التشفير'));
    });

    current.on('key_exchange', async ({ pub }) => {
      const active = session;
      if (!active) return;
      try {
        const crypto = await active.cryptoP;
        const fingerprint = await crypto.establish(pub);
        if (active.closed) return;
        active.resolve();
        set({ status: 'chatting', fingerprint });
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
          addText('peer', text);
          if (shouldPlayIncomingSound()) playIncomingMessageSound();
        }
      } catch {
        if (!active.closed) addSystem('وصلتك رسالة لا يمكن فتحها');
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

    current.on('partner_left', () => {
      const wasActive = get().status !== 'ended';
      closeSession();
      resetVoice();
      if (!wasActive) return;
      addSystem('الطرف التاني غادر الشات');
      set({ status: 'ended', fingerprint: null });
    });

    current.on('disconnect', () => {
      const wasActive = get().status !== 'idle' && get().status !== 'ended';
      closeSession();
      resetVoice();
      if (!wasActive) return;
      addSystem('انقطع الاتصال بالسيرفر');
      set({ status: 'ended', fingerprint: null });
    });

    current.on('connect_error', () => {
      const wasActive = get().status !== 'ended';
      closeSession();
      resetVoice();
      if (!wasActive) return;
      addSystem('تعذر الاتصال بالسيرفر');
      set({ status: 'ended', fingerprint: null });
    });

    socket = current;
    return current;
  };

  return {
    status: 'idle',
    fingerprint: null,
    messages: [],
    voiceState: 'locked',
    recording: false,
    voicePreparing: false,
    voiceDraft: null,
    voiceCooldownUntil: 0,

    findPartner: () => {
      const status = get().status;
      if (status === 'searching' || status === 'handshaking' || status === 'chatting') return;
      unlockMatchSound();
      const current = ensureSocket();
      closeSession();
      resetVoice();
      set({ status: 'searching', fingerprint: null, messages: [] });
      if (current.connected) {
        current.emit('find_partner');
      } else {
        current.once('connect', () => current.emit('find_partner'));
        current.connect();
      }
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
        addText('me', trimmed);
        return true;
      } catch {
        addSystem('تعذر إرسال الرسالة');
        return false;
      }
    },

    leave: () => {
      socket?.emit('leave');
      closeSession();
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
    },

    cancelRecording: async () => {
      const currentRecorder = recorder;
      recorder = null;
      set({ recording: false });
      if (currentRecorder) {
        try {
          await currentRecorder.cancel();
        } catch {
          addSystem('تعذر إيقاف الميكروفون');
        }
      }
    },
  };
});
