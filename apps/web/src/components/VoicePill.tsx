'use client';

import React, {
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent,
} from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import { ArrowLeft01Icon, Mic01Icon } from '@hugeicons/core-free-icons';

export type VoicePillMode = 'auto' | 'hold' | 'toggle';
export type VoicePillSource = 'simulated' | 'mic';
export type VoicePillStopReason =
  | 'release'
  | 'tap'
  | 'key'
  | 'escape'
  | 'blur'
  | 'disabled'
  | 'mic-denied'
  | 'cancel'
  | 'unmount';

export interface VoicePillProps {
  mode?: VoicePillMode;
  holdAfter?: number;
  reactive?: VoicePillSource;
  disabled?: boolean;
  active?: boolean;
  ariaLabel?: string;
  onStart?: (
    info: { source: VoicePillSource },
  ) => void | boolean | Promise<void | boolean>;
  onStop?: (info: { reason: VoicePillStopReason; duration: number }) => void;
  className?: string;
  showTime?: boolean;
  waveform?: boolean;
  slideToCancel?: boolean;
  cancelDistance?: number;
  cancelLabel?: string;
  attack?: number;
  release?: number;
  sensitivity?: number;
  floor?: number;
}

interface AudioBits {
  ctx: AudioContext;
  stream?: MediaStream | null;
  src?: MediaStreamAudioSourceNode | null;
  analyser?: AnalyserNode | null;
  buf?: Uint8Array<ArrayBuffer> | null;
}

interface State {
  listening: boolean;
  pointerId: number | null;
  ownPress: boolean;
  downX: number;
  sliding: boolean;
  hist: number[];
  tick: number;
  acc: number;
  downAt: number;
  startedAt: number;
  raf: number;
  last: number;
  env: number;
  t0: number;
  audio: AudioBits | null;
}

interface Cfg {
  attack: number;
  release: number;
  sensitivity: number;
  floor: number;
  mode: VoicePillMode;
  holdAfter: number;
  reactive: VoicePillSource;
  showTime: boolean;
  waveform: boolean;
  slideToCancel: boolean;
  cancelDistance: number;
  cancelLabel: string;
  onStart?: VoicePillProps['onStart'];
  onStop?: VoicePillProps['onStop'];
}

declare global {
  interface Window {
    webkitAudioContext?: typeof AudioContext;
  }
}

const LOOP = 4.8;
const SYLLABLES = [
  [0.1, 0.16, 0.9],
  [0.3, 0.12, 0.7],
  [0.5, 0.2, 1],
  [0.95, 0.14, 0.8],
  [1.15, 0.1, 0.6],
  [1.3, 0.22, 0.95],
  [1.9, 0.16, 0.85],
  [2.12, 0.12, 0.7],
  [2.3, 0.18, 0.9],
  [2.55, 0.1, 0.5],
  [3.05, 0.24, 1],
  [3.4, 0.12, 0.75],
  [3.6, 0.16, 0.9],
];
const MIC_BINS = [
  [1, 4],
  [4, 11],
  [11, 33],
];
const MIC_GAIN = 2.2;
const DT_MAX = 0.05;
const SLIDE_MIN = 4;
const SAMPLE_TIME = 1 / 15;

const simulatedLevel = (t: number) => {
  const u = t % LOOP;
  let a = 0.06;
  for (const [s, d, p] of SYLLABLES) {
    const x = (u - s) / d;
    if (x >= 0 && x <= 1) {
      a = Math.max(a, p * 0.5 * (1 - Math.cos(2 * Math.PI * x)));
    }
  }
  return a * (0.7 + 0.3 * Math.abs(Math.sin(2 * Math.PI * 7.1 * u)));
};

const micLevel = (analyser: AnalyserNode, buf: Uint8Array<ArrayBuffer>) => {
  analyser.getByteFrequencyData(buf);
  let total = 0;
  for (const [lo, hi] of MIC_BINS) {
    let sum = 0;
    for (let i = lo; i < hi; i += 1) sum += buf[i];
    total += sum / ((hi - lo) * 255);
  }
  return (total / MIC_BINS.length) * MIC_GAIN;
};

const drawWave = (
  state: State,
  canvas: HTMLCanvasElement,
  level: number,
  color: string,
  floor: number,
  dt: number,
) => {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const rect = canvas.getBoundingClientRect();
  const width = Math.max(1, Math.round(rect.width * dpr));
  const height = Math.max(1, Math.round(rect.height * dpr));
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const context = canvas.getContext('2d');
  if (!context) return;
  const barWidth = 2 * dpr;
  const step = 3 * dpr;
  const maxBars = Math.ceil(width / step) + 1;
  if (state.hist.length < maxBars) {
    state.hist = Array(maxBars - state.hist.length)
      .fill(0)
      .concat(state.hist);
  } else if (state.hist.length > maxBars) {
    state.hist = state.hist.slice(-maxBars);
  }
  state.acc = Math.max(state.acc, level);
  state.tick += dt;
  if (state.tick >= SAMPLE_TIME) {
    state.tick %= SAMPLE_TIME;
    state.hist.push(state.acc);
    state.acc = 0;
    if (state.hist.length > maxBars) state.hist.shift();
  }
  const shift = (state.tick / SAMPLE_TIME) * step;
  context.clearRect(0, 0, width, height);
  context.fillStyle = color;
  for (let i = 0; i < state.hist.length; i += 1) {
    const value = state.hist[state.hist.length - 1 - i];
    const x = width - (i + 1) * step - shift;
    if (x + barWidth < 0) break;
    const barHeight = Math.max(
      barWidth,
      (floor + (1 - floor) * value) * height,
    );
    context.globalAlpha = 0.28 + 0.72 * value;
    context.beginPath();
    context.roundRect(x, (height - barHeight) / 2, barWidth, barHeight, barWidth / 2);
    context.fill();
  }
  context.globalAlpha = 1;
};

const clock = (milliseconds: number) => {
  const seconds = Math.floor(milliseconds / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};

const openMic = async (state: State) => {
  const AudioContextConstructor = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextConstructor || !navigator.mediaDevices?.getUserMedia) {
    throw new Error('unsupported');
  }
  state.audio ??= { ctx: new AudioContextConstructor() };
  const audio = state.audio;
  if (audio.ctx.state === 'suspended') void audio.ctx.resume();
  const startedAt = state.startedAt;
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  if (!state.listening || state.startedAt !== startedAt) {
    stream.getTracks().forEach((track) => track.stop());
    return;
  }
  audio.stream = stream;
  audio.src = audio.ctx.createMediaStreamSource(stream);
  audio.analyser = audio.ctx.createAnalyser();
  audio.analyser.fftSize = 256;
  audio.analyser.smoothingTimeConstant = 0;
  audio.src.connect(audio.analyser);
  audio.buf = new Uint8Array(audio.analyser.frequencyBinCount);
};

const closeMic = (state: State) => {
  const audio = state.audio;
  if (!audio?.stream) return;
  audio.stream.getTracks().forEach((track) => track.stop());
  audio.src?.disconnect();
  audio.stream = null;
  audio.src = null;
  audio.analyser = null;
  audio.buf = null;
};

const VoicePill: React.FC<VoicePillProps> = ({
  mode = 'auto',
  holdAfter = 300,
  reactive = 'simulated',
  disabled = false,
  active = false,
  ariaLabel = 'تسجيل رسالة صوتية',
  onStart,
  onStop,
  className = '',
  showTime = true,
  waveform = true,
  slideToCancel = true,
  cancelDistance = 64,
  cancelLabel = 'إلغاء',
  attack = 40,
  release = 240,
  sensitivity = 1,
  floor = 0.1,
}) => {
  const [listening, setListening] = useState(false);
  const [pressed, setPressed] = useState(false);
  const [input, setInput] = useState<'pointer' | 'key'>('pointer');
  const [sliding, setSliding] = useState(false);
  const timeRef = useRef<HTMLSpanElement>(null);
  const rootRef = useRef<HTMLButtonElement>(null);
  const waveRef = useRef<HTMLCanvasElement>(null);
  const reduceMotion = useRef(false);
  const previousActive = useRef(active);
  const stateRef = useRef<State>({
    listening: false,
    pointerId: null,
    ownPress: false,
    downX: 0,
    sliding: false,
    hist: [],
    tick: 0,
    acc: 0,
    downAt: 0,
    startedAt: 0,
    raf: 0,
    last: 0,
    env: 0,
    t0: 0,
    audio: null,
  });
  const cfg = useRef<Cfg>({} as Cfg);
  cfg.current = {
    attack,
    release,
    sensitivity,
    floor,
    mode,
    holdAfter,
    reactive,
    showTime,
    waveform,
    slideToCancel,
    cancelDistance,
    cancelLabel,
    onStart,
    onStop,
  };

  const frame = (now: number) => {
    const state = stateRef.current;
    const config = cfg.current;
    const dt = Math.min((now - state.last) / 1000, DT_MAX);
    state.last = now;
    let target = 0;
    if (state.listening) {
      if (state.audio?.analyser && state.audio.buf) {
        target = micLevel(state.audio.analyser, state.audio.buf);
      } else if (config.reactive !== 'mic') {
        target = simulatedLevel((now - state.t0) / 1000);
      }
    }
    target = Math.min(1, target * config.sensitivity);
    const tau = Math.max(1, target > state.env ? config.attack : config.release) / 1000;
    state.env += (target - state.env) * (1 - Math.exp(-dt / tau));
    if (state.listening && config.showTime && timeRef.current) {
      const text = clock(now - state.startedAt);
      if (timeRef.current.textContent !== text) timeRef.current.textContent = text;
    }
    const root = rootRef.current;
    if (
      state.listening &&
      config.waveform &&
      waveRef.current &&
      root &&
      !reduceMotion.current
    ) {
      drawWave(
        state,
        waveRef.current,
        state.env,
        getComputedStyle(root).color,
        config.floor,
        dt,
      );
    }
    state.raf = state.listening ? requestAnimationFrame(frame) : 0;
  };

  const end = (reason: VoicePillStopReason) => {
    const state = stateRef.current;
    const config = cfg.current;
    if (!state.listening) return;
    state.listening = false;
    closeMic(state);
    if (state.raf) cancelAnimationFrame(state.raf);
    state.raf = 0;
    setListening(false);
    setInput(reason === 'key' || reason === 'escape' ? 'key' : 'pointer');
    config.onStop?.({
      reason,
      duration: Math.round(performance.now() - state.startedAt),
    });
  };

  const begin = (kind: 'pointer' | 'key') => {
    const state = stateRef.current;
    const config = cfg.current;
    if (state.listening || disabled) return;
    state.listening = true;
    state.hist = [];
    state.tick = 0;
    state.acc = 0;
    state.env = 0;
    state.startedAt = performance.now();
    state.t0 = state.startedAt;
    state.last = state.startedAt;
    if (timeRef.current) timeRef.current.textContent = '0:00';
    setListening(true);
    setInput(kind);
    if (!state.raf) state.raf = requestAnimationFrame(frame);
    const startedAt = state.startedAt;
    const result = config.onStart?.({ source: config.reactive });
    void Promise.resolve(result).then(
      (success) => {
        if (success === false && state.listening && state.startedAt === startedAt) {
          end('mic-denied');
        }
      },
      () => {
        if (state.listening && state.startedAt === startedAt) end('mic-denied');
      },
    );
    if (config.reactive === 'mic') {
      void openMic(state).catch(() => {
        if (state.startedAt === startedAt) end('mic-denied');
      });
    }
  };

  const settleSlide = () => {
    const state = stateRef.current;
    const root = rootRef.current;
    state.sliding = false;
    setSliding(false);
    if (root) delete root.dataset.sliding;
  };

  const onPointerMove = (event: PointerEvent<HTMLButtonElement>) => {
    const state = stateRef.current;
    const config = cfg.current;
    const root = rootRef.current;
    if (
      !root ||
      state.pointerId !== event.pointerId ||
      !config.slideToCancel ||
      !state.listening ||
      !state.ownPress
    ) {
      return;
    }
    const dx = event.clientX - state.downX;
    if (!state.sliding && dx > -SLIDE_MIN) return;
    state.sliding = true;
    setSliding(true);
    root.dataset.sliding = '';
    const pull = Math.max(0, -dx);
    if (pull >= config.cancelDistance) {
      settleSlide();
      end('cancel');
    }
  };

  const onPointerDown = (event: PointerEvent<HTMLButtonElement>) => {
    const state = stateRef.current;
    if (disabled || event.button !== 0 || !event.isPrimary || state.pointerId !== null) {
      return;
    }
    state.pointerId = event.pointerId;
    state.downX = event.clientX;
    state.downAt = performance.now();
    event.currentTarget.setPointerCapture(event.pointerId);
    setPressed(true);
    state.ownPress = !state.listening;
    if (!state.listening) begin('pointer');
  };

  const onPointerUp = (event: PointerEvent<HTMLButtonElement>) => {
    const state = stateRef.current;
    const config = cfg.current;
    if (event.pointerId !== state.pointerId) return;
    state.pointerId = null;
    setPressed(false);
    if (state.sliding) settleSlide();
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if (!state.listening) return;
    if (event.type !== 'pointerup') {
      end('cancel');
      return;
    }
    const held = performance.now() - state.downAt;
    const isHold = config.mode === 'hold' || (config.mode === 'auto' && held >= config.holdAfter);
    if (state.ownPress) {
      if (isHold) end('release');
    } else {
      end(held < config.holdAfter ? 'tap' : 'release');
    }
  };

  const onClick = (event: MouseEvent<HTMLButtonElement>) => {
    if (event.detail !== 0 || stateRef.current.pointerId !== null) return;
    if (stateRef.current.listening) end('key');
    else begin('key');
  };

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => {
      reduceMotion.current = media.matches;
    };
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    if (previousActive.current && !active && stateRef.current.listening) {
      end('disabled');
    }
    previousActive.current = active;
  }, [active]);

  useEffect(() => {
    if (disabled) end('disabled');
  }, [disabled]);

  useEffect(() => {
    const state = stateRef.current;
    return () => {
      end('unmount');
      cancelAnimationFrame(state.raf);
      void state.audio?.ctx.close();
    };
  }, []);

  return (
    <button
      type="button"
      disabled={disabled}
      aria-label={listening ? 'إيقاف التسجيل ومعاينة الرسالة' : ariaLabel}
      aria-pressed={listening}
      className={`voice-pill${className ? ` ${className}` : ''}`}
      data-state={listening ? 'listening' : 'idle'}
      data-pressed={pressed ? '' : undefined}
      data-input={input}
      data-sliding={sliding ? '' : undefined}
      ref={rootRef}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onLostPointerCapture={onPointerUp}
      onClick={onClick}
      onContextMenu={(event) => event.preventDefault()}
    >
      <span className="voice-pill-surface" aria-hidden="true" />
      {waveform && listening ? (
        <canvas
          ref={waveRef}
          className="voice-pill-wave"
          aria-hidden="true"
        />
      ) : null}
      {slideToCancel && sliding ? (
        <span className="voice-pill-cancel" aria-hidden="true">
          <HugeiconsIcon icon={ArrowLeft01Icon} size={12} strokeWidth={2.2} />
          <span>{cancelLabel}</span>
        </span>
      ) : null}
      {showTime && listening ? (
        <span ref={timeRef} className="voice-pill-time" aria-hidden="true">
          0:00
        </span>
      ) : null}
      <span className="voice-pill-center" aria-hidden="true">
        {listening ? (
          <span className="voice-pill-stop" />
        ) : (
          <HugeiconsIcon
            icon={Mic01Icon}
            className="voice-pill-mic"
            size={24}
            strokeWidth={2}
          />
        )}
      </span>
    </button>
  );
};

export default VoicePill;
