'use client';

export default function TypingIndicator() {
  return (
    <div
      className="chat-typing-bubble"
      role="status"
      aria-live="polite"
      aria-label="الطرف الآخر يكتب رسالة"
    >
      <span className="chat-typing-dot" aria-hidden="true" />
      <span className="chat-typing-dot" aria-hidden="true" />
      <span className="chat-typing-dot" aria-hidden="true" />
    </div>
  );
}
