'use client';

import { useEffect, useRef, useState } from 'react';

const WAVEFORM_BARS = Array.from({ length: 24 }, (_, index) => index);

type VoiceMessagePlayerProps = {
  src: string;
  durationMs?: number;
  label: string;
  variant?: 'message' | 'draft';
  disabled?: boolean;
};

const formatTime = (milliseconds: number) => {
  const seconds = Math.floor(milliseconds / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};

export default function VoiceMessagePlayer({
  src,
  durationMs = 0,
  label,
  variant = 'message',
  disabled = false,
}: VoiceMessagePlayerProps) {
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTimeMs, setCurrentTimeMs] = useState(0);
  const [mediaDurationMs, setMediaDurationMs] = useState(0);
  const [playbackRate, setPlaybackRate] = useState<1 | 2>(1);
  const [playbackError, setPlaybackError] = useState(false);
  const totalDurationMs = durationMs > 0 ? durationMs : mediaDurationMs;
  const displayedTimeMs =
    playing || currentTimeMs > 0 ? currentTimeMs : totalDurationMs;

  useEffect(() => {
    if (disabled) audio.current?.pause();
  }, [disabled]);

  const togglePlayback = async () => {
    const player = audio.current;
    if (!player || disabled) return;
    if (!player.paused) {
      player.pause();
      return;
    }

    if (player.ended) player.currentTime = 0;
    player.playbackRate = playbackRate;
    try {
      await player.play();
      setPlaybackError(false);
    } catch {
      setPlaybackError(true);
    }
  };

  const togglePlaybackRate = () => {
    const nextRate = playbackRate === 1 ? 2 : 1;
    if (audio.current) audio.current.playbackRate = nextRate;
    setPlaybackRate(nextRate);
  };

  const seekTo = (milliseconds: number) => {
    const player = audio.current;
    if (!player || player.readyState === 0 || !Number.isFinite(player.duration)) {
      return;
    }
    const nextTime = Math.max(0, Math.min(milliseconds, player.duration * 1000));
    player.currentTime = nextTime / 1000;
    setCurrentTimeMs(nextTime);
  };

  return (
    <div
      className={`voice-player is-${variant}`}
      role="group"
      aria-label={label}
      dir="ltr"
    >
      <button
        type="button"
        className="voice-player-play"
        onClick={() => void togglePlayback()}
        disabled={disabled}
        aria-label={playing ? 'إيقاف الرسالة الصوتية' : 'تشغيل الرسالة الصوتية'}
        aria-pressed={playing}
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none">
          {playing ? (
            <path d="M7 5h4v14H7zm6 0h4v14h-4z" fill="currentColor" />
          ) : (
            <path d="m8 5 11 7-11 7V5Z" fill="currentColor" />
          )}
        </svg>
      </button>
      <div
        className="voice-player-wave"
        role="slider"
        tabIndex={totalDurationMs > 0 ? 0 : -1}
        aria-label="موضع التشغيل"
        aria-valuemin={0}
        aria-valuemax={Math.floor(totalDurationMs / 1000)}
        aria-valuenow={Math.floor(currentTimeMs / 1000)}
        aria-valuetext={`${formatTime(currentTimeMs)} من ${formatTime(totalDurationMs)}`}
        onClick={(event) => {
          const bounds = event.currentTarget.getBoundingClientRect();
          if (bounds.width === 0) return;
          const progress = Math.max(
            0,
            Math.min(1, (event.clientX - bounds.left) / bounds.width),
          );
          seekTo(progress * totalDurationMs);
        }}
        onKeyDown={(event) => {
          const player = audio.current;
          if (!player || player.readyState === 0) return;
          const step = event.shiftKey ? 10000 : 5000;
          if (event.key === 'ArrowRight' || event.key === 'ArrowUp') {
            event.preventDefault();
            seekTo(player.currentTime * 1000 + step);
          } else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') {
            event.preventDefault();
            seekTo(player.currentTime * 1000 - step);
          } else if (event.key === 'Home') {
            event.preventDefault();
            seekTo(0);
          } else if (event.key === 'End') {
            event.preventDefault();
            seekTo(player.duration * 1000);
          }
        }}
      >
        {WAVEFORM_BARS.map((index) => (
          <span
            key={index}
            data-played={
              index <
              Math.floor(
                (currentTimeMs / Math.max(totalDurationMs, 1)) *
                  WAVEFORM_BARS.length,
              )
                ? 'true'
                : undefined
            }
          />
        ))}
      </div>
      <span className="voice-player-time" aria-live="off">
        {formatTime(displayedTimeMs)}
      </span>
      <button
        type="button"
        className="voice-player-speed"
        onClick={togglePlaybackRate}
        disabled={disabled}
        aria-label={`سرعة التشغيل ${playbackRate}x، اضغط للتبديل إلى ${playbackRate === 1 ? 2 : 1}x`}
        aria-pressed={playbackRate === 2}
      >
        {playbackRate}×
      </button>
      <audio
        ref={audio}
        className="voice-player-audio"
        src={src}
        preload="metadata"
        aria-hidden="true"
        tabIndex={-1}
        onLoadedMetadata={(event) => {
          const duration = event.currentTarget.duration;
          if (Number.isFinite(duration)) setMediaDurationMs(duration * 1000);
        }}
        onTimeUpdate={(event) =>
          setCurrentTimeMs(event.currentTarget.currentTime * 1000)
        }
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setCurrentTimeMs(totalDurationMs);
        }}
        onError={() => setPlaybackError(true)}
      />
      {playbackError && (
        <span className="voice-player-error" role="alert">
          تعذر تشغيل الرسالة الصوتية.
        </span>
      )}
    </div>
  );
}
