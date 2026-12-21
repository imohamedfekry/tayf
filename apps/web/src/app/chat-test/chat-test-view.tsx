'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import FoldSend from '@/components/FoldSend';
import StatusMark, { type StatusMarkStatus } from '@/components/StatusMark';
import VoicePill from '@/components/VoicePill';
import VoiceMessagePlayer from '@/components/VoiceMessagePlayer';
import TypingIndicator from '@/components/TypingIndicator';
import VoiceRecordingIndicator from '@/components/VoiceRecordingIndicator';
import { useChat } from '../../lib/chat/chat-store';
import type { Status } from '../../lib/chat/chat-store';

const SKIP_CONFIRM_MS = 4000;

const statusLabels: Record<Status, string> = {
  idle: 'جاهز',
  searching: 'جاري البحث',
  handshaking: 'تأمين الاتصال',
  chatting: 'متصل',
  reconnecting: 'استعادة الاتصال',
  ended: 'انتهت المحادثة',
};

export default function ChatTest() {
  const {
    status,
    messages,
    voiceState,
    recording,
    voicePreparing,
    voiceDraft,
    voiceCooldownUntil,
    findPartner,
    send,
    leave,
    skip,
    requestVoice,
    respondVoice,
    startRecording,
    stopRecordingForPreview,
    sendVoiceDraft,
    discardVoiceDraft,
    cancelRecording,
    keepState,
    keepOffer,
    contacts,
    onlineContactIds,
    pendingContactInvite,
    requestKeep,
    respondKeep,
    inviteContact,
    respondContactInvite,
    setTyping,
    setVoiceRecording,
    typingFrom,
    voiceRecordingFrom,
  } = useChat();
  const [text, setText] = useState('');
  const [now, setNow] = useState(Date.now());
  const [skipConfirmUntil, setSkipConfirmUntil] = useState<number | null>(null);
  const [keepPromptDismissed, setKeepPromptDismissed] = useState(false);
  const [sendError, setSendError] = useState(false);
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [voiceRequestOpen, setVoiceRequestOpen] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [sendingVoice, setSendingVoice] = useState(false);
  const messageScroller = useRef<HTMLElement | null>(null);
  const keepMessagesAtBottom = useRef(true);
  const isChatting = status === 'chatting';
  const busy =
    status === 'searching' ||
    status === 'handshaking' ||
    status === 'reconnecting';
  const skipConfirming = skipConfirmUntil !== null && skipConfirmUntil > now;
  const keepPanelVisible =
    keepState.kind === 'available' ||
    keepState.kind === 'requesting' ||
    keepState.kind === 'incoming' ||
    keepState.kind === 'confirmed' ||
    keepState.kind === 'declined';
  const hasKeepPanel = keepOffer !== null || keepPanelVisible;
  const showKeepPanel =
    hasKeepPanel &&
    keepPanelVisible &&
    !(keepState.kind === 'available' && keepPromptDismissed);
  const statusMark: StatusMarkStatus = busy
    ? 'running'
    : isChatting
      ? 'done'
      : status === 'ended'
        ? 'cancelled'
        : 'pending';
  const requestSkip = useCallback(() => {
    if (skipConfirmUntil !== null && skipConfirmUntil > Date.now()) {
      setSkipConfirmUntil(null);
      skip();
    } else {
      setSkipConfirmUntil(Date.now() + SKIP_CONFIRM_MS);
    }
  }, [skip, skipConfirmUntil]);
  const stopTyping = useCallback(() => {
    if (typingTimerRef.current) {
      clearTimeout(typingTimerRef.current);
      typingTimerRef.current = null;
    }
    setTyping(false);
  }, [setTyping]);

  // إيقاف مؤشر التايبينج إذا ترك المستخدم الصفحة وهو ما زال يكتب
  useEffect(() => {
    return () => {
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
      setTyping(false);
    };
  }, [setTyping]);

  const sendMessage = useCallback(async () => {
    const sent = await send(text);
    if (sent) {
      setText('');
      // أوقف مؤشر التايبينج فورًا حتى لا يبقى معلقًا بعد الإرسال
      stopTyping();
    }
    setSendError(!sent);
    return sent;
  }, [send, text, stopTyping]);

  const handleTextChange = useCallback(
    (event: React.ChangeEvent<HTMLTextAreaElement>) => {
      const value = event.target.value;
      setText(value);
      // مسح النص بالكامل = لم يعد يكتب شيئًا
      if (!value.trim()) {
        stopTyping();
        return;
      }
      setTyping(true);
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
      typingTimerRef.current = setTimeout(() => {
        typingTimerRef.current = null;
        setTyping(false);
      }, 3000);
    },
    [setTyping, stopTyping]
  );

  // Enter يرسل الرسالة، Shift+Enter ينزل سطر جديد
  const handleInputKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (event.key !== 'Enter' || event.shiftKey) return;
      event.preventDefault();
      void sendMessage();
    },
    [sendMessage]
  );

  const sendVoicePreview = async () => {
    if (sendingVoice) return;
    setSendingVoice(true);
    setPreviewError(null);
    try {
      const sent = await sendVoiceDraft();
      if (!sent) setPreviewError('تعذر الإرسال. يمكنك المحاولة مرة أخرى.');
    } finally {
      setSendingVoice(false);
    }
  };
  const discardVoicePreview = () => {
    discardVoiceDraft();
  };

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (skipConfirmUntil === null) return;
    const timeout = window.setTimeout(
      () => setSkipConfirmUntil(null),
      Math.max(0, skipConfirmUntil - Date.now()),
    );
    return () => window.clearTimeout(timeout);
  }, [skipConfirmUntil]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.repeat) return;
      if (voiceRequestOpen) {
        event.preventDefault();
        setVoiceRequestOpen(false);
        return;
      }
      if (status === 'chatting') {
        event.preventDefault();
        requestSkip();
      } else if (status === 'idle' || status === 'ended') {
        event.preventDefault();
        findPartner();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [findPartner, requestSkip, status, voiceRequestOpen]);

  useEffect(() => {
    if (!isChatting) setSkipConfirmUntil(null);
  }, [isChatting]);

  useEffect(() => {
    // الإخفاء مرتبط بعرض البقاء على تواصل الحالي، وليس بحالة المحادثة
    setKeepPromptDismissed(false);
  }, [keepOffer?.roomId]);

  useEffect(() => {
    if (!isChatting) setVoiceRequestOpen(false);
  }, [isChatting]);

  useEffect(() => {
    setPreviewError(null);
  }, [voiceDraft?.previewUrl]);

  useEffect(() => {
    if (text) setSendError(false);
  }, [text]);

  useEffect(() => {
    keepMessagesAtBottom.current = true;
  }, [status]);

  useEffect(() => {
    const scroller = messageScroller.current;
    if (scroller && keepMessagesAtBottom.current) {
      const behavior = window.matchMedia('(prefers-reduced-motion: reduce)')
        .matches
        ? 'auto'
        : 'smooth';
      scroller.scrollTo({ top: scroller.scrollHeight, behavior });
    }
  }, [messages.length, showKeepPanel, keepState.kind]);

  const headline =
    status === 'ended'
      ? 'كنت تتحدث مع شخص مجهول'
      : isChatting
        ? 'أنت الآن تتحدث مع شخص غريب، قل مرحبًا!'
        : 'دردشة عشوائية، لحظات وتبدأ حكاية جديدة';
  const skipControl = (
    <button
      type="button"
      onClick={requestSkip}
      aria-label={skipConfirming ? 'تأكيد تخطي المحادثة' : 'تخطي المحادثة'}
      aria-pressed={skipConfirming}
      className={`chat-skip-button${skipConfirming ? ' is-confirming' : ''}`}
    >
      <span dir="auto">{skipConfirming ? 'متأكد؟' : 'تخطي'}</span>
      <kbd>Esc</kbd>
      <span aria-hidden="true" className="chat-skip-progress" />
    </button>
  );
  const keepPanel = (
    <section className="chat-keep-panel is-in-feed" aria-live="polite">
      {keepState.kind === 'available' && (
        <>
          <div className="chat-keep-actions">
            <button
              type="button"
              className="chat-control-primary"
              onClick={requestKeep}
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none">
                <path
                  d="m8 11 3 3a2 2 0 0 0 2.8 0l3.7-3.7M3.5 8.5 7 5l4 1 2-1 4 1 4.5 4.5-5 5-2-2m-11-7L2 9l3 3 2-2m10-4 3-2 3 3-2 2"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              البقاء على تواصل
            </button>
            <button
              type="button"
              className="chat-keep-dismiss"
              onClick={() => setKeepPromptDismissed(true)}
              aria-label="إغلاق عرض البقاء على تواصل"
              title="إغلاق"
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none">
                <path
                  d="m6 6 12 12M18 6 6 18"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinecap="round"
                />
              </svg>
            </button>
          </div>
          <p>
            {keepOffer
              ? `هل تحب أن تتحدثا مجددًا؟ ما زال بإمكانكما البقاء على تواصل لمدة ${Math.ceil(
                  Math.max(0, keepOffer.deadlineAt - now) / 60_000,
                )} دقيقة.`
              : 'هل تحب أن تتحدثا مجددًا في يوم آخر؟'}
          </p>
        </>
      )}
      {keepState.kind === 'requesting' && <p>بانتظار موافقة الطرف الآخر…</p>}
      {keepState.kind === 'incoming' && (
        <>
          <div className="chat-keep-actions">
            <button
              type="button"
              className="chat-control-primary"
              onClick={() => respondKeep(true)}
            >
              موافقة
            </button>
            <button
              type="button"
              className="chat-control-secondary"
              onClick={() => respondKeep(false)}
            >
              ليس الآن
            </button>
          </div>
          <p>الطرف الآخر يريد حفظ جهة الاتصال.</p>
        </>
      )}
      {keepState.kind === 'declined' && <p>لم يوافق الطرف الآخر على دعوة جهة الاتصال.</p>}
      {keepState.kind === 'confirmed' && (
        <p>تمت الموافقة. جارٍ التحقق من جهة الاتصال وحفظها على هذا الجهاز…</p>
      )}
    </section>
  );

  return (
    <main className="chat-screen" dir="rtl">
      <header className="chat-topbar">
        <div className="chat-topbar-inner">
          <a href="/" aria-label="طيف - الصفحة الرئيسية" className="chat-brand">
            <span className="chat-brand-mark" aria-hidden="true">
              ط
            </span>
            <span>طيف</span>
          </a>

          <div className="chat-topbar-actions">
            <div
              className="chat-status"
              aria-live="polite"
              data-status={status}
              data-testid="chat-status"
            >
              <span className="chat-status-mark" aria-hidden="true">
                <StatusMark status={statusMark} />
              </span>
              <span>{statusLabels[status]}</span>
            </div>

            {isChatting && (
              <button
                type="button"
                onClick={leave}
                aria-label="إنهاء المحادثة"
                title="إنهاء المحادثة"
                className="chat-icon-button"
              >
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none">
                  <path
                    d="M6 6l12 12M18 6 6 18"
                    stroke="currentColor"
                    strokeWidth="1.7"
                    strokeLinecap="round"
                  />
                </svg>
              </button>
            )}
          </div>
        </div>
      </header>

      <div className="chat-feed-shell">
        <section
          ref={messageScroller}
          onScroll={(event) => {
            const element = event.currentTarget;
            keepMessagesAtBottom.current =
              element.scrollHeight - element.scrollTop - element.clientHeight <
              100;
          }}
          className="chat-feed"
        >
        <div
          className={`chat-feed-inner${messages.length === 0 ? ' is-empty' : ''}`}
        >
          <section
            className={`chat-intro${messages.length === 0 ? ' is-empty' : ''}`}
          >
            {messages.length === 0 && (
              <svg
                aria-hidden="true"
                className="chat-empty-mark"
                viewBox="0 0 64 64"
                fill="none"
              >
                <path
                  d="M12 14.5h25a10 10 0 0 1 10 10v12a10 10 0 0 1-10 10H25l-9 6v-6a10 10 0 0 1-8-10v-12a10 10 0 0 1 4-8Z"
                  stroke="currentColor"
                  strokeWidth="2"
                />
                <path
                  d="M25 25h13M25 33h8"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              </svg>
            )}
            <h1 className="chat-headline">{headline}</h1>
            <p className="chat-kindness">كن لطيفًا، وحافظ على خصوصيتك.</p>
            <p className="chat-privacy">
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none">
                <rect
                  x="5"
                  y="10"
                  width="14"
                  height="11"
                  rx="2"
                  stroke="currentColor"
                  strokeWidth="1.7"
                />
                <path
                  d="M8 10V7a4 4 0 0 1 8 0v3"
                  stroke="currentColor"
                  strokeWidth="1.7"
                />
              </svg>
              <span>المحادثة مشفرة، ولا تُحفظ الرسائل على خوادمنا.</span>
            </p>
            {showKeepPanel && messages.length === 0 && keepPanel}
            {status === 'ended' && (
              <p className="chat-ended">انتقل الطرف الآخر إلى محادثة جديدة.</p>
            )}
            {/* {fingerprint && (
              <details className="chat-fingerprint">
                <summary>بصمة التشفير</summary>
                <code dir="ltr">{fingerprint}</code>
              </details>
            )} */}
          </section>

          {messages.length > 0 && (
            <ul
              className="chat-messages"
              aria-label="رسائل المحادثة"
              aria-live="polite"
              dir="ltr"
            >
              {messages.map((message) => (
                <li
                  key={message.id}
                  className={`chat-message-row ${
                    message.kind === 'system'
                      ? 'is-system'
                      : message.from === 'me'
                        ? 'is-mine'
                        : 'is-peer'
                  }`}
                >
                  {message.kind === 'system' ? (
                    <p className="chat-system-message" dir="rtl">
                      {message.text}
                    </p>
                  ) : (
                    <article
                      className={`chat-message ${
                        message.from === 'me' ? 'is-mine' : 'is-peer'
                      }${message.kind === 'voice' ? ' is-voice' : ''}`}
                      dir="rtl"
                    >
                      {message.kind === 'text' ? (
                        <p>{message.text}</p>
                      ) : (
                        <div className="chat-voice-message">
                          <VoiceMessagePlayer
                            src={message.url}
                            durationMs={message.durationMs}
                            label={`رسالة صوتية من ${message.from === 'me' ? 'أنا' : 'الطرف الآخر'}`}
                          />
                        </div>
                      )}
                    </article>
                  )}
                </li>
              ))}
            </ul>
          )}
          {showKeepPanel && messages.length > 0 && keepPanel}
        </div>
        </section>
        {isChatting && (typingFrom || voiceRecordingFrom) && (
          <div className="chat-activity">
            {typingFrom && <TypingIndicator />}
            {voiceRecordingFrom && <VoiceRecordingIndicator />}
          </div>
        )}
      </div>

      <footer className="chat-footer">
        {pendingContactInvite && (
          <section className="chat-keep-panel" aria-live="polite">
            <div className="chat-keep-actions">
              <button
                type="button"
                className="chat-control-primary"
                onClick={() => respondContactInvite(true)}
              >
                قبول الدعوة
              </button>
              <button
                type="button"
                className="chat-control-secondary"
                onClick={() => respondContactInvite(false)}
              >
                رفض
              </button>
            </div>
            <p>هناك دعوة محادثة جديدة.</p>
          </section>
        )}

        {isChatting &&
          (voiceState === 'requesting' ||
            voiceState === 'declined' ||
            (voiceState === 'open' && now < voiceCooldownUntil)) && (
            <section
              className="chat-voice-tools"
              aria-label="الرسائل الصوتية"
              aria-live="polite"
            >
              {voiceState === 'requesting' && (
                <p>في انتظار موافقة الطرف الآخر…</p>
              )}
              {voiceState === 'declined' && (
                <p>
                  تم رفض الطلب. لا يمكنك طلب تفعيل الصوت مرة أخرى في هذه المحادثة.
                </p>
              )}
              {voiceState === 'open' && now < voiceCooldownUntil && (
                <span>
                  يمكنك التسجيل بعد {Math.ceil((voiceCooldownUntil - now) / 1000)} ث
                </span>
              )}
            </section>
          )}

        <div className="chat-compose-shell">
          {isChatting && (voiceRequestOpen || voiceState === 'incoming') && (
            <div
              className="chat-voice-confirm"
              role="group"
              aria-label="تفعيل الرسائل الصوتية"
              aria-live="polite"
              dir="rtl"
            >
              {voiceState === 'incoming' ? (
                <>
                  <p className="chat-voice-confirm-text">
                    الطرف الآخر يريد تفعيل الرسائل الصوتية. هل توافق؟
                  </p>
                  <div className="chat-voice-confirm-actions">
                    <button
                      type="button"
                      className="chat-control-primary"
                      onClick={() => respondVoice(true)}
                    >
                      قبول
                    </button>
                    <button
                      type="button"
                      className="chat-control-secondary"
                      onClick={() => respondVoice(false)}
                    >
                      رفض
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <p className="chat-voice-confirm-text">
                    تفعيل الرسائل الصوتية؟ يبدأ التسجيل فقط بعد موافقتكما.
                  </p>
                  <div className="chat-voice-confirm-actions">
                    <button
                      type="button"
                      className="chat-control-primary"
                      onClick={() => {
                        requestVoice();
                        setVoiceRequestOpen(false);
                      }}
                    >
                      أرسل الطلب
                    </button>
                    <button
                      type="button"
                      className="chat-control-secondary"
                      onClick={() => setVoiceRequestOpen(false)}
                    >
                      ليس الآن
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
          {isChatting ? (
            voiceDraft ? (
              <>
                <div className="chat-compose-form">
                  {skipControl}
                  <div
                    className="chat-voice-draft"
                    dir="ltr"
                    role="group"
                    aria-label="معاينة الرسالة الصوتية"
                  >
                    <button
                      type="button"
                      className="chat-voice-preview-delete"
                      onClick={discardVoicePreview}
                      disabled={sendingVoice}
                      aria-label="حذف التسجيل"
                    >
                      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none">
                        <path
                          d="M4 7h16M10 11v6m4-6v6M6 7l1 14h10l1-14M9 7V4h6v3"
                          stroke="currentColor"
                          strokeWidth="1.7"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                    </button>
                    <VoiceMessagePlayer
                      key={voiceDraft.previewUrl}
                      src={voiceDraft.previewUrl}
                      durationMs={voiceDraft.durationMs}
                      label="معاينة الرسالة الصوتية"
                      variant="draft"
                      disabled={sendingVoice}
                    />
                    <button
                      type="button"
                      className="chat-voice-preview-send"
                      onClick={() => void sendVoicePreview()}
                      disabled={sendingVoice}
                      aria-label="إرسال الرسالة الصوتية"
                      aria-busy={sendingVoice}
                    >
                      {sendingVoice ? (
                        <span className="chat-start-spinner" aria-hidden="true" />
                      ) : (
                        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none">
                          <path
                            d="m3 3 18 9-18 9 3-9-3-9Z"
                            stroke="currentColor"
                            strokeWidth="1.7"
                            strokeLinejoin="round"
                          />
                          <path
                            d="M6 12h15"
                            stroke="currentColor"
                            strokeWidth="1.7"
                            strokeLinecap="round"
                          />
                        </svg>
                      )}
                    </button>
                  </div>
                </div>
                {previewError && (
                  <p className="chat-send-error" role="alert">
                    {previewError}
                  </p>
                )}
              </>
            ) : voicePreparing ? (
              <div className="chat-compose-form">
                {skipControl}
                <div className="chat-voice-preparing" role="status" aria-live="polite">
                  <span className="chat-start-spinner" aria-hidden="true" />
                  <span>جارٍ تجهيز معاينة الرسالة الصوتية…</span>
                </div>
              </div>
            ) : (
              <>
                <form
                  className="chat-compose-form"
                  onSubmit={async (event) => {
                    event.preventDefault();
                    await sendMessage();
                  }}
                >
                  {skipControl}
                  <div
                    className={`chat-input-bar${recording ? ' is-recording' : ''}`}
                    dir="rtl"
                  >
                    {text.trim() ? (
                      <FoldSend
                        onSend={sendMessage}
                        onSuccess={() => setSendError(false)}
                        onError={() => setSendError(true)}
                        label="إرسال الرسالة"
                        pendingLabel="جارٍ الإرسال"
                        successLabel="تم الإرسال"
                        retryLabel="تعذر الإرسال، حاول مجددًا"
                        className="chat-send-button"
                      />
                    ) : voiceState === 'open' ? (
                      <VoicePill
                        active={recording}
                        disabled={now < voiceCooldownUntil || voicePreparing}
                        ariaLabel="بدء تسجيل رسالة صوتية"
                        reactive="simulated"
                        showTime
                        waveform
                        slideToCancel
                        cancelLabel="إلغاء"
                        onStart={() => startRecording()}
                        onStop={({ reason }) => {
                          if (
                            reason === 'cancel' ||
                            reason === 'blur' ||
                            reason === 'disabled' ||
                            reason === 'mic-denied' ||
                            reason === 'unmount'
                          ) {
                            void cancelRecording();
                          } else {
                            void stopRecordingForPreview();
                          }
                        }}
                      />
                    ) : (
                      <button
                        type="button"
                        className="chat-voice-request-button"
                        onClick={() => setVoiceRequestOpen(true)}
                        disabled={voiceState !== 'locked'}
                        aria-label={
                          voiceState === 'locked'
                            ? 'طلب تفعيل الرسائل الصوتية'
                            : 'الرسائل الصوتية غير متاحة'
                        }
                        aria-expanded={voiceRequestOpen}
                        aria-busy={voiceState === 'requesting'}
                      >
                        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none">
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
                      </button>
                    )}
                    {recording && (
                      <button
                        type="button"
                        className="chat-recording-cancel"
                        onClick={() => void cancelRecording()}
                        aria-label="إلغاء التسجيل"
                        title="إلغاء التسجيل"
                      >
                        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none">
                          <path
                            d="m6 6 12 12M18 6 6 18"
                            stroke="currentColor"
                            strokeWidth="1.7"
                            strokeLinecap="round"
                          />
                        </svg>
                        <span>إلغاء</span>
                      </button>
                    )}
                    <textarea
                      aria-label="اكتب رسالتك"
                      autoComplete="off"
                      className="chat-input"
                      disabled={recording || voicePreparing}
                      value={text}
                      onChange={handleTextChange}
                      onKeyDown={handleInputKeyDown}
                      placeholder="اكتب شيئًا…"
                      rows={1}
                      dir="auto"
                    />
                  </div>
                </form>
                {sendError && (
                  <p className="chat-send-error" role="alert">
                    تعذر إرسال الرسالة. اضغط على زر الإرسال للمحاولة مجددًا.
                  </p>
                )}
              </>
            )
          ) : (
            <button
              type="button"
              onClick={findPartner}
              disabled={busy}
              aria-busy={busy}
              className="chat-start-button"
            >
              <span>
                {busy
                  ? status === 'searching'
                    ? 'جاري البحث عن شخص…'
                    : status === 'reconnecting'
                      ? 'جارٍ استعادة الاتصال…'
                      : 'جارٍ تأمين المحادثة…'
                  : status === 'ended'
                    ? 'ابدأ محادثة جديدة'
                    : 'ابدأ محادثة'}
              </span>
              {busy ? (
                <span className="chat-start-spinner" aria-hidden="true" />
              ) : (
                <kbd>Esc</kbd>
              )}
            </button>
          )}
        </div>
        {contacts.length > 0 && (
          <details className="chat-contacts">
            <summary>
              جهات الاتصال المحفوظة ({contacts.length})
              {onlineContactIds.size > 0 && `، ${onlineContactIds.size} متصل الآن`}
            </summary>
            <ul>
              {contacts.map((contact) => (
                <li key={contact.id}>
                  <span>{contact.nickname || 'جهة اتصال'}</span>
                  <span className="chat-contact-status">
                    {onlineContactIds.has(contact.id) ? 'متصل' : 'غير متصل'}
                  </span>
                  <button
                    type="button"
                    className="chat-contact-invite"
                    disabled={!onlineContactIds.has(contact.id) || busy || isChatting}
                    onClick={() => void inviteContact(contact.id)}
                  >
                    دعوة
                  </button>
                </li>
              ))}
            </ul>
          </details>
        )}
      </footer>
    </main>
  );
}
