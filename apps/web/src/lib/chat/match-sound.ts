let audioContext: AudioContext | null = null;
let audioReady: Promise<boolean> | null = null;

export function unlockMatchSound(): void {
  if (typeof window === 'undefined' || !window.AudioContext) return;

  audioContext ??= new window.AudioContext();
  audioReady =
    audioContext.state === 'running'
      ? Promise.resolve(true)
      : audioContext.resume().then(
          () => true,
          () => false,
        );
}

export function playMatchSound(): void {
  playNotes([
    { frequency: 660, delay: 0, duration: 0.12 },
    { frequency: 880, delay: 0.13, duration: 0.2 },
  ]);
}

export function playIncomingMessageSound(): void {
  playNotes([
    { frequency: 880, delay: 0, duration: 0.1 },
    { frequency: 660, delay: 0.12, duration: 0.16 },
  ]);
}

function playNotes(notes: { frequency: number; delay: number; duration: number }[]): void {
  const context = audioContext;
  const ready = audioReady;
  if (!context || !ready) return;

  void ready.then((enabled) => {
    if (!enabled) return;

    const play = () => {
      if (context.state !== 'running') return;

      const start = context.currentTime;
      for (const note of notes) {
        const oscillator = context.createOscillator();
        const volume = context.createGain();
        const begins = start + note.delay;
        const ends = begins + note.duration;

        oscillator.type = 'sine';
        oscillator.frequency.setValueAtTime(note.frequency, begins);
        volume.gain.setValueAtTime(0.0001, begins);
        volume.gain.exponentialRampToValueAtTime(0.07, begins + 0.02);
        volume.gain.exponentialRampToValueAtTime(0.0001, ends);
        oscillator.connect(volume);
        volume.connect(context.destination);
        oscillator.start(begins);
        oscillator.stop(ends);
      }
    };

    if (context.state === 'running') {
      play();
    } else {
      void context.resume().then(play, () => undefined);
    }
  });
}
