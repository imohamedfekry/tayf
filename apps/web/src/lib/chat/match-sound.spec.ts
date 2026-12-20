import { afterEach, describe, expect, it, vi } from 'vitest';

class FakeAudioParam {
  setValueAtTime = vi.fn();
  exponentialRampToValueAtTime = vi.fn();
}

class FakeOscillator {
  frequency = new FakeAudioParam();
  type: OscillatorType = 'sine';
  connect = vi.fn();
  start = vi.fn();
  stop = vi.fn();
}

class FakeGain {
  gain = new FakeAudioParam();
  connect = vi.fn();
}

class FakeAudioContext {
  static instance: FakeAudioContext;
  state: AudioContextState = 'suspended';
  currentTime = 1;
  destination = {};
  oscillators: FakeOscillator[] = [];

  constructor() {
    FakeAudioContext.instance = this;
  }

  resume(): Promise<void> {
    this.state = 'running';
    return Promise.resolve();
  }

  createOscillator(): FakeOscillator {
    const oscillator = new FakeOscillator();
    this.oscillators.push(oscillator);
    return oscillator;
  }

  createGain(): FakeGain {
    return new FakeGain();
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('match notification sounds', () => {
  it('uses a distinct locally generated tone for incoming messages', async () => {
    vi.stubGlobal('window', { AudioContext: FakeAudioContext });
    const { unlockMatchSound, playIncomingMessageSound, playMatchSound } =
      await import('./match-sound.js');

    unlockMatchSound();
    playMatchSound();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(FakeAudioContext.instance.oscillators).toHaveLength(2);
    expect(
      FakeAudioContext.instance.oscillators.map((oscillator) =>
        oscillator.frequency.setValueAtTime.mock.calls[0]?.[0],
      ),
    ).toEqual([660, 880]);

    playIncomingMessageSound();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(FakeAudioContext.instance.oscillators).toHaveLength(4);
    expect(
      FakeAudioContext.instance.oscillators.slice(2).map((oscillator) =>
        oscillator.frequency.setValueAtTime.mock.calls[0]?.[0],
      ),
    ).toEqual([880, 660]);
  });
});
