'use client';

export default function VoiceRecordingIndicator() {
  return (
    <div
      className="chat-voice-rec-bubble"
      role="status"
      aria-live="polite"
      aria-label="الطرف الآخر يسجل رسالة صوتية"
      dir="rtl"
    >
      <span className="chat-voice-rec-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none">
          <rect
            x="9"
            y="3"
            width="6"
            height="12"
            rx="3"
            stroke="currentColor"
            strokeWidth="1.7"
          />
          <path
            d="M5 11a7 7 0 0 0 14 0M12 18v3m-4 0h8"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
          />
        </svg>
        <span className="chat-voice-rec-live" />
      </span>
      <span className="chat-voice-rec-bars" aria-hidden="true">
        <i />
        <i />
        <i />
        <i />
        <i />
      </span>
      <span className="chat-voice-rec-label">يسجّل رسالة صوتية…</span>
    </div>
  );
}
