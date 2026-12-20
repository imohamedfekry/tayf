import { MAX_VOICE_SECONDS } from '@tayf/shared';

export type VoiceMimeType =
  | 'audio/webm;codecs=opus'
  | 'audio/mp4'
  | 'audio/ogg;codecs=opus';

export type VoiceRecorderErrorCode =
  | 'permission-denied'
  | 'no-device'
  | 'unsupported'
  | 'empty-recording';

export class VoiceRecorderError extends Error {
  constructor(readonly code: VoiceRecorderErrorCode) {
    super(code);
  }
}

export type VoiceRecording = { audio: Uint8Array; mime: string; durationMs: number };

const MIME_TYPES: VoiceMimeType[] = [
  'audio/webm;codecs=opus',
  'audio/mp4',
  'audio/ogg;codecs=opus',
];

export function pickMimeType(isSupported: (mime: string) => boolean): VoiceMimeType | null {
  return MIME_TYPES.find(isSupported) ?? null;
}

function recorderError(error: unknown): VoiceRecorderError {
  if (error instanceof VoiceRecorderError) return error;
  const name = error instanceof DOMException ? error.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return new VoiceRecorderError('permission-denied');
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return new VoiceRecorderError('no-device');
  }
  return new VoiceRecorderError('unsupported');
}

function stopTracks(stream: MediaStream | null): void {
  stream?.getTracks().forEach((track) => track.stop());
}

export class VoiceRecorder {
  private stream: MediaStream | null = null;
  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private completion: Promise<VoiceRecording> | null = null;
  private resolveCompletion: ((recording: VoiceRecording) => void) | null = null;
  private rejectCompletion: ((error: VoiceRecorderError) => void) | null = null;
  private timeout: ReturnType<typeof setTimeout> | null = null;
  private startedAt = 0;
  private mime = '';
  private cancelled = false;

  constructor(
    private readonly onAutoStop: (recording: Promise<VoiceRecording>) => void,
  ) {}

  async start(): Promise<void> {
    if (this.recorder?.state === 'recording') {
      throw new VoiceRecorderError('unsupported');
    }
    if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      throw new VoiceRecorderError('unsupported');
    }

    const mime = pickMimeType((type) => MediaRecorder.isTypeSupported(type));
    if (!mime) throw new VoiceRecorderError('unsupported');

    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (error) {
      throw recorderError(error);
    }

    try {
      this.recorder = new MediaRecorder(this.stream, {
        mimeType: mime,
        audioBitsPerSecond: 24_000,
      });
      this.mime = mime;
      this.chunks = [];
      this.cancelled = false;
      this.startedAt = Date.now();
      this.completion = new Promise<VoiceRecording>((resolve, reject) => {
        this.resolveCompletion = resolve;
        this.rejectCompletion = reject;
      });

      this.recorder.ondataavailable = (event) => {
        if (event.data.size) this.chunks.push(event.data);
      };
      this.recorder.onstop = () => {
        void this.finish();
      };
      this.recorder.start(1000);
      this.timeout = setTimeout(() => {
        const recording = this.stop();
        this.onAutoStop(recording);
      }, MAX_VOICE_SECONDS * 1000);
    } catch (error) {
      this.cleanup();
      throw recorderError(error);
    }
  }

  async stop(): Promise<VoiceRecording> {
    const recorder = this.recorder;
    const completion = this.completion;
    if (!recorder || !completion) throw new VoiceRecorderError('unsupported');
    this.clearTimeout();
    try {
      if (recorder.state !== 'inactive') recorder.stop();
      return await completion;
    } catch (error) {
      const typed = recorderError(error);
      this.rejectCompletion?.(typed);
      this.cleanup();
      throw typed;
    }
  }

  async cancel(): Promise<void> {
    const recorder = this.recorder;
    const completion = this.completion;
    if (!recorder || !completion) {
      stopTracks(this.stream);
      this.stream = null;
      return;
    }
    this.cancelled = true;
    this.clearTimeout();
    try {
      if (recorder.state !== 'inactive') recorder.stop();
      await completion;
    } finally {
      this.cleanup();
    }
  }

  private async finish(): Promise<void> {
    try {
      const durationMs = Math.min(Date.now() - this.startedAt, MAX_VOICE_SECONDS * 1000);
      const blob = new Blob(this.chunks, { type: this.recorder?.mimeType || this.mime });
      if (!this.cancelled && !blob.size) {
        throw new VoiceRecorderError('empty-recording');
      }
      const audio = this.cancelled ? new Uint8Array() : new Uint8Array(await blob.arrayBuffer());
      this.resolveCompletion?.({
        audio,
        mime: blob.type || this.mime,
        durationMs,
      });
    } catch (error) {
      const typed = recorderError(error);
      this.rejectCompletion?.(typed);
    } finally {
      this.cleanup();
    }
  }

  private cleanup(): void {
    stopTracks(this.stream);
    this.stream = null;
    this.recorder = null;
    this.completion = null;
    this.resolveCompletion = null;
    this.rejectCompletion = null;
    this.chunks = [];
    this.clearTimeout();
  }

  private clearTimeout(): void {
    if (this.timeout !== null) clearTimeout(this.timeout);
    this.timeout = null;
  }
}
