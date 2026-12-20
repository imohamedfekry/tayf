import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VoiceRecorder, VoiceRecorderError, pickMimeType } from './voice-recorder.js';

class FakeMediaRecorder {
  static supported = ['audio/webm;codecs=opus'];
  static lastTimeslice: number | undefined;
  static emitChunk = true;
  static isTypeSupported(type: string): boolean {
    return this.supported.includes(type);
  }

  state: RecordingState = 'inactive';
  mimeType: string;
  ondataavailable: ((event: BlobEvent) => void) | null = null;
  onstop: ((event: Event) => void) | null = null;

  constructor(_stream: MediaStream, options: MediaRecorderOptions) {
    this.mimeType = options.mimeType ?? '';
  }

  start(timeslice?: number): void {
    FakeMediaRecorder.lastTimeslice = timeslice;
    this.state = 'recording';
  }

  stop(): void {
    if (FakeMediaRecorder.emitChunk) {
      this.ondataavailable?.({ data: new Blob([new Uint8Array([1, 2, 3])]) } as BlobEvent);
    }
    this.state = 'inactive';
    this.onstop?.(new Event('stop'));
  }
}

function setupGetUserMedia(
  implementation: () => Promise<MediaStream> = async () =>
    ({ getTracks: () => [track] }) as unknown as MediaStream,
) {
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: implementation } });
  vi.stubGlobal('MediaRecorder', FakeMediaRecorder as unknown as typeof MediaRecorder);
}

const track = { stop: vi.fn() };

beforeEach(() => {
  track.stop.mockClear();
  FakeMediaRecorder.supported = ['audio/webm;codecs=opus'];
  FakeMediaRecorder.lastTimeslice = undefined;
  FakeMediaRecorder.emitChunk = true;
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('voice recorder', () => {
  it('chooses the first supported recording mime type', () => {
    expect(pickMimeType((type) => type === 'audio/mp4')).toBe('audio/mp4');
    expect(pickMimeType(() => false)).toBeNull();
  });

  it('stops microphone tracks after recording completes', async () => {
    setupGetUserMedia();
    const recorder = new VoiceRecorder(() => {});
    await recorder.start();
    const recording = await recorder.stop();
    expect(recording.audio).toEqual(new Uint8Array([1, 2, 3]));
    expect(recording.mime).toBe('audio/webm;codecs=opus');
    expect(FakeMediaRecorder.lastTimeslice).toBe(1000);
    expect(track.stop).toHaveBeenCalledOnce();
  });

  it('stops microphone tracks when cancelled', async () => {
    setupGetUserMedia();
    const recorder = new VoiceRecorder(() => {});
    await recorder.start();
    await recorder.cancel();
    expect(track.stop).toHaveBeenCalledOnce();
  });

  it('rejects empty recordings and still stops microphone tracks', async () => {
    setupGetUserMedia();
    FakeMediaRecorder.emitChunk = false;
    const recorder = new VoiceRecorder(() => {});
    await recorder.start();
    await expect(recorder.stop()).rejects.toMatchObject({ code: 'empty-recording' });
    expect(track.stop).toHaveBeenCalledOnce();
  });

  it('stops automatically at the voice duration limit', async () => {
    vi.useFakeTimers();
    setupGetUserMedia();
    let resolveAutomatic!: (result: { durationMs: number }) => void;
    let rejectAutomatic!: (error: unknown) => void;
    const automatic = new Promise<{ durationMs: number }>((resolve, reject) => {
      resolveAutomatic = resolve;
      rejectAutomatic = reject;
    });
    const recorder = new VoiceRecorder((recording) =>
      void recording.then(resolveAutomatic, rejectAutomatic),
    );
    await recorder.start();
    await vi.advanceTimersByTimeAsync(60_000);
    const result = await automatic;
    expect(result.durationMs).toBe(60_000);
    expect(track.stop).toHaveBeenCalledOnce();
  });

  it('maps microphone permission denial and missing devices', async () => {
    setupGetUserMedia(() => Promise.reject(new DOMException('denied', 'NotAllowedError')));
    await expect(new VoiceRecorder(() => {}).start()).rejects.toMatchObject({
      code: 'permission-denied',
    });

    setupGetUserMedia(() => Promise.reject(new DOMException('missing', 'NotFoundError')));
    await expect(new VoiceRecorder(() => {}).start()).rejects.toMatchObject({
      code: 'no-device',
    });
    expect(new VoiceRecorderError('unsupported').code).toBe('unsupported');
  });
});
