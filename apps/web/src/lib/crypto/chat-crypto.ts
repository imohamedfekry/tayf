import { IV_BYTES, MAX_VOICE_BYTES, PUB_KEY_BYTES } from '@tayf/shared';
import type { ContactSeed } from './contact-crypto.js';

type U8 = Uint8Array<ArrayBuffer>; // محتاج TypeScript 5.7 أو أحدث

const VERSION = 1;
const BLOCK = 64;
const MAX_TEXT_BYTES = 4000;
const VOICE_MIME = /^audio\/(?:webm|mp4|ogg)(?:\s*;\s*codecs=[a-z0-9._-]+(?:\s*,\s*[a-z0-9._-]+)*)?$/i;
const ECDH = { name: 'ECDH', namedCurve: 'P-256' } as const;
const enc = new TextEncoder();
const dec = new TextDecoder();

export const MsgType = { Text: 1, Voice: 2, Proof: 3 } as const;
export type MsgType = (typeof MsgType)[keyof typeof MsgType];
export type ChatRole = 0 | 1;

export type Sealed = { iv: U8; ct: U8; n: number };
export type SealedInput = {
  iv: ArrayBuffer | Uint8Array;
  ct: ArrayBuffer | Uint8Array;
  n: number;
};

export class ChatCryptoError extends Error {}

function toU8(x: ArrayBuffer | ArrayBufferView): U8 {
  if (x instanceof ArrayBuffer) return new Uint8Array(x.slice(0));
  const out = new Uint8Array(x.byteLength);
  out.set(new Uint8Array(x.buffer, x.byteOffset, x.byteLength));
  return out;
}

function concat(...parts: Uint8Array[]): U8 {
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

function compare(a: Uint8Array, b: Uint8Array): number {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! - b[i]!;
  return 0;
}

// بيتربط بالرسالة: النسخة + دور المرسل + النوع + العداد
function aad(role: 0 | 1, type: MsgType, n: number): U8 {
  const b = new Uint8Array(7);
  b[0] = VERSION;
  b[1] = role;
  b[2] = type;
  new DataView(b.buffer).setUint32(3, n);
  return b;
}

// [طول 4 بايت][البيانات][أصفار] لحد مضاعف 64، عشان الطول ما يتكشفش
function pad(plain: Uint8Array): U8 {
  const out = new Uint8Array(Math.ceil((plain.length + 4) / BLOCK) * BLOCK);
  new DataView(out.buffer).setUint32(0, plain.length);
  out.set(plain, 4);
  return out;
}

function unpad(padded: U8): U8 {
  if (padded.length < 4) throw new ChatCryptoError('bad padding');
  const len = new DataView(padded.buffer).getUint32(0);
  if (len > padded.length - 4) throw new ChatCryptoError('bad padding');
  return padded.slice(4, 4 + len);
}

function fingerprint(hash: Uint8Array): string {
  const hex = [...hash.slice(0, 12)]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
  return hex.match(/.{4}/g)!.join(' ');
}

export class ChatCrypto {
  readonly publicKey: U8;
  private priv: CryptoKey | null;
  private key: CryptoKey | null = null;
  private contactSeed: ContactSeed | null = null;
  private transcriptBytes: U8 | null = null;
  private roleValue: ChatRole = 0;
  private peerRole: ChatRole = 1;
  private sendN = 0;
  private lastRecvN = -1;
  private sealChain: Promise<unknown> = Promise.resolve();
  private openChain: Promise<unknown> = Promise.resolve();

  private constructor(priv: CryptoKey, pub: U8) {
    this.priv = priv;
    this.publicKey = pub;
  }

  get myRole(): ChatRole {
    if (!this.transcriptBytes) throw new ChatCryptoError('not established');
    return this.roleValue;
  }

  get role(): ChatRole {
    return this.myRole;
  }

  get transcript(): U8 {
    if (!this.transcriptBytes) throw new ChatCryptoError('not established');
    return toU8(this.transcriptBytes);
  }

  static async create(): Promise<ChatCrypto> {
    const kp = await crypto.subtle.generateKey(ECDH, false, ['deriveBits']);
    const pub = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
    return new ChatCrypto(kp.privateKey, pub);
  }

  /** بيرجّع البصمة اللي ممكن الطرفين يقارنوها */
  async establish(peerPubIn: ArrayBuffer | Uint8Array): Promise<string> {
    if (!this.priv) throw new ChatCryptoError('closed');
    if (this.key) throw new ChatCryptoError('already established');

    const peerPub = toU8(peerPubIn);
    if (peerPub.length !== PUB_KEY_BYTES || peerPub[0] !== 4) {
      throw new ChatCryptoError('invalid peer key');
    }
    const order = compare(this.publicKey, peerPub);
    if (order === 0) throw new ChatCryptoError('peer key equals ours'); // منع الانعكاس

    let peerKey: CryptoKey;
    try {
      peerKey = await crypto.subtle.importKey('raw', peerPub, ECDH, false, []);
    } catch {
      throw new ChatCryptoError('invalid peer key');
    }

    const bits = new Uint8Array(
      await crypto.subtle.deriveBits({ name: 'ECDH', public: peerKey }, this.priv, 256),
    );
    const [lo, hi] = order < 0 ? [this.publicKey, peerPub] : [peerPub, this.publicKey];
    const transcript = concat(lo, hi);
    const salt = new Uint8Array(await crypto.subtle.digest('SHA-256', transcript));

    let seedBits: U8 | null = null;
    try {
      const hkdf = await crypto.subtle.importKey('raw', bits, 'HKDF', false, [
        'deriveKey',
        'deriveBits',
      ]);
      const chatKey = await crypto.subtle.deriveKey(
        { name: 'HKDF', hash: 'SHA-256', salt, info: enc.encode('tayf/v1/chat-key') },
        hkdf,
        { name: 'AES-GCM', length: 256 },
        false,
        ['encrypt', 'decrypt'],
      );
      seedBits = new Uint8Array(
        await crypto.subtle.deriveBits(
          { name: 'HKDF', hash: 'SHA-256', salt, info: enc.encode('tayf/v1/contact-seed') },
          hkdf,
          256,
        ),
      );
      const contactSeed = await crypto.subtle.importKey('raw', seedBits, 'HKDF', false, [
        'deriveKey',
        'deriveBits',
      ]);
      this.key = chatKey;
      this.contactSeed = contactSeed;
    } finally {
      bits.fill(0);
      seedBits?.fill(0);
    }

    // الدور بيتحدد من ترتيب المفتاحين، فالطرفين يتفقوا من غير كلام
    this.roleValue = order < 0 ? 0 : 1;
    this.peerRole = order < 0 ? 1 : 0;
    this.transcriptBytes = transcript;
    this.priv = null; // مش محتاجينه تاني

    const fp = await crypto.subtle.digest(
      'SHA-256',
      concat(enc.encode('tayf/v1/fingerprint'), transcript),
    );
    return fingerprint(new Uint8Array(fp));
  }

  seal(type: MsgType, plain: Uint8Array): Promise<Sealed> {
    // تسلسل، عشان الرسايل تتبعت بنفس ترتيب العداد
    const run = this.sealChain.then(() => this.sealNow(type, plain));
    this.sealChain = run.catch(() => {});
    return run;
  }

  open(type: MsgType, m: SealedInput): Promise<U8> {
    const run = this.openChain.then(() => this.openNow(type, m));
    this.openChain = run.catch(() => {});
    return run;
  }

  encryptText(text: string): Promise<Sealed> {
    const bytes = enc.encode(text);
    if (bytes.length === 0 || bytes.length > MAX_TEXT_BYTES) {
      return Promise.reject(new ChatCryptoError('invalid text length'));
    }
    return this.seal(MsgType.Text, bytes);
  }

  async decryptText(m: SealedInput): Promise<string> {
    return dec.decode(await this.open(MsgType.Text, m));
  }

  encryptProof(proof: Uint8Array): Promise<Sealed> {
    if (proof.length !== 32) {
      return Promise.reject(new ChatCryptoError('invalid proof length'));
    }
    return this.seal(MsgType.Proof, proof);
  }

  async decryptProof(m: SealedInput): Promise<U8> {
    const proof = await this.open(MsgType.Proof, m);
    if (proof.length !== 32) throw new ChatCryptoError('invalid proof length');
    return proof;
  }

  encryptVoice(audio: Uint8Array, mime: string): Promise<Sealed> {
    const mimeBytes = enc.encode(mime);
    if (!audio.length || !mimeBytes.length || mimeBytes.length > 255 || !VOICE_MIME.test(mime)) {
      return Promise.reject(new ChatCryptoError('invalid voice data'));
    }

    const plainLength = 1 + mimeBytes.length + audio.length;
    const ciphertextLength = Math.ceil((plainLength + 4) / BLOCK) * BLOCK + 16;
    if (ciphertextLength > MAX_VOICE_BYTES) {
      return Promise.reject(new ChatCryptoError('voice message too large'));
    }

    const plain = new Uint8Array(plainLength);
    plain[0] = mimeBytes.length;
    plain.set(mimeBytes, 1);
    plain.set(audio, 1 + mimeBytes.length);
    return this.seal(MsgType.Voice, plain);
  }

  async decryptVoice(m: SealedInput): Promise<{ audio: U8; mime: string }> {
    const plain = await this.open(MsgType.Voice, m);
    if (plain.length < 2) throw new ChatCryptoError('bad voice layout');
    const mimeLength = plain[0]!;
    if (!mimeLength || mimeLength >= plain.length) throw new ChatCryptoError('bad voice layout');

    let mime: string;
    try {
      mime = dec.decode(plain.subarray(1, 1 + mimeLength));
    } catch {
      throw new ChatCryptoError('bad voice mime');
    }
    if (!VOICE_MIME.test(mime)) throw new ChatCryptoError('unsupported voice mime');

    return { audio: plain.slice(1 + mimeLength), mime };
  }

  /** بيمسح المراجع. (CryptoKey مش ممكن يتصفّر يدوياً، فبنسيبه للـ GC) */
  destroy() {
    this.priv = null;
    this.key = null;
  }

  takeContactSeed(): ContactSeed {
    if (!this.contactSeed) throw new ChatCryptoError('contact seed unavailable');
    const seed = this.contactSeed;
    this.contactSeed = null;
    return seed;
  }

  discardContactSeed(): void {
    this.contactSeed = null;
  }

  private requireKey(): CryptoKey {
    if (!this.key) throw new ChatCryptoError('not established');
    return this.key;
  }

  private async sealNow(type: MsgType, plain: Uint8Array): Promise<Sealed> {
    const key = this.requireKey();
    const n = this.sendN++;
    if (n > 0xffffffff) throw new ChatCryptoError('counter exhausted');
    const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
    const ct = new Uint8Array(
      await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv, additionalData: aad(this.roleValue, type, n) },
        key,
        pad(plain),
      ),
    );
    return { iv, ct, n };
  }

  private async openNow(type: MsgType, m: SealedInput): Promise<U8> {
    const key = this.requireKey();
    // مسموح بفجوات (السيرفر ممكن يرفض رسايل)، ممنوع التكرار أو الرجوع لورا
    if (!Number.isSafeInteger(m.n) || m.n <= this.lastRecvN || m.n > 0xffffffff) {
      throw new ChatCryptoError('replayed or out-of-order');
    }
    const iv = toU8(m.iv);
    if (iv.length !== IV_BYTES) throw new ChatCryptoError('bad iv');

    let padded: U8;
    try {
      padded = new Uint8Array(
        await crypto.subtle.decrypt(
          { name: 'AES-GCM', iv, additionalData: aad(this.peerRole, type, m.n) },
          key,
          toU8(m.ct),
        ),
      );
    } catch {
      throw new ChatCryptoError('decrypt failed');
    }
    this.lastRecvN = m.n; // بعد النجاح بس
    return unpad(padded);
  }
}