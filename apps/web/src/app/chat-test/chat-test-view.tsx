'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useChat } from '../../lib/chat/chat-store';
import type { Status } from '../../lib/chat/chat-store';

const SKIP_CONFIRM_MS = 4000;

const statusLabels: Record<Status, string> = {
  idle: 'جاهز',
  searching: 'جاري البحث',
  handshaking: 'تأمين الاتصال',
  chatting: 'متصل',
  ended: 'انتهت المحادثة',
};

export default function ChatTest() {
  const {
    status,
    fingerprint,
    messages,
    voiceState,
    recording,
    recordingStartedAt,
    voiceCooldownUntil,
    findPartner,
    send,
    leave,
    skip,
    requestVoice,
    respondVoice,
    startRecording,
    stopAndSendVoice,
    cancelRecording,
  } = useChat();
  const [text, setText] = useState('');
  const [now, setNow] = useState(Date.now());
  const [skipConfirmUntil, setSkipConfirmUntil] = useState<number | null>(null);
  const messageScroller = useRef<HTMLElement | null>(null);
  const keepMessagesAtBottom = useRef(true);
  const isChatting = status === 'chatting';
  const busy = status === 'searching' || status === 'handshaking';
  const skipConfirming = skipConfirmUntil !== null && skipConfirmUntil > now;
  const skipProgress = skipConfirming
    ? Math.max(0, ((skipConfirmUntil - now) / SKIP_CONFIRM_MS) * 100)
    : 0;
  const requestSkip = useCallback(() => {
    if (skipConfirmUntil !== null && skipConfirmUntil > Date.now()) {
      setSkipConfirmUntil(null);
      skip();
    } else {
      setSkipConfirmUntil(Date.now() + SKIP_CONFIRM_MS);
    }
  }, [skip, skipConfirmUntil]);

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
  }, [findPartner, requestSkip, status]);

  useEffect(() => {
    if (!isChatting) setSkipConfirmUntil(null);
  }, [isChatting]);

  useEffect(() => {
    keepMessagesAtBottom.current = true;
  }, [status]);

  useEffect(() => {
    const scroller = messageScroller.current;
    if (scroller && keepMessagesAtBottom.current) {
      scroller.scrollTo({ top: scroller.scrollHeight, behavior: 'smooth' });
    }
  }, [messages.length]);

  const headline =
    status === 'ended'
      ? 'كنت تتحدث مع شخص مجهول'
      : isChatting
        ? 'أنت الآن تتحدث مع شخص غريب، قل مرحبًا!'
        : 'دردشة عشوائية، لحظات وتبدأ حكاية جديدة';

  return (
    <main
      className="flex h-[100dvh] min-h-0 flex-col overflow-hidden bg-[#19140f] text-[#eee6dc]"
      dir="rtl"
    >
      <header className="shrink-0 border-b border-[#342b22]">
        <div
          className="mx-auto flex h-[60px] max-w-[820px] items-center justify-between px-4 sm:px-6"
          dir="ltr"
        >
          <div className="flex min-w-0 items-center gap-3">
            <a href="/" aria-label="طيف - الصفحة الرئيسية" className="flex items-center gap-2">
              <span className="flex size-8 items-center justify-center rounded-[10px] bg-[#f3c74f] text-sm font-black text-[#291f13]">
                ط
              </span>
              <span className="font-semibold tracking-tight text-[#f1e7dc]">طيف</span>
            </a>
            <span className="h-4 w-px bg-[#493d31]" />
            <span
              className="inline-flex items-center gap-2 text-sm text-[#d0c0ad]"
              aria-live="polite"
              data-status={status}
              data-testid="chat-status"
            >
              <span
                className={`size-2 rounded-full ${
                  isChatting
                    ? 'bg-emerald-400'
                    : busy
                      ? 'animate-pulse bg-amber-300'
                      : 'bg-[#847463]'
                }`}
              />
              {statusLabels[status]}
              {isChatting && (
                <svg
                  aria-label="الاتصال مشفر"
                  role="img"
                  viewBox="0 0 24 24"
                  fill="none"
                  className="size-4 text-emerald-400"
                >
                  <rect x="5" y="10" width="14" height="11" rx="2" stroke="currentColor" strokeWidth="1.7" />
                  <path d="M8 10V7a4 4 0 0 1 8 0v3" stroke="currentColor" strokeWidth="1.7" />
                </svg>
              )}
            </span>
          </div>

          {isChatting && (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={leave}
                aria-label="إنهاء المحادثة"
                title="إنهاء المحادثة"
                className="rounded-lg p-2 text-[#b8a895] transition hover:bg-[#2b231c] hover:text-rose-300 focus-visible:outline-2 focus-visible:outline-[#f3c74f]"
              >
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className="size-5">
                  <path d="M6 6l12 12M18 6 6 18" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
                </svg>
              </button>
            </div>
          )}
        </div>
      </header>

      <section
        ref={messageScroller}
        onScroll={(event) => {
          const element = event.currentTarget;
          keepMessagesAtBottom.current =
            element.scrollHeight - element.scrollTop - element.clientHeight < 100;
        }}
        className="min-h-0 flex-1 touch-pan-y overflow-y-auto overscroll-contain px-3 [-webkit-overflow-scrolling:touch] sm:px-6"
      >
        <div className="mx-auto flex min-h-full w-full max-w-[820px] flex-col">
          <section className="shrink-0 px-2 pb-5 pt-4 text-center sm:px-4 sm:pb-6 sm:pt-6">
            <h1 className="text-sm font-semibold text-[#f0e7dc] sm:text-base">{headline}</h1>
            <p className="mt-1 text-xs text-[#b8a895] sm:text-sm">
              كن لطيفًا، وحافظ على خصوصيتك.
            </p>
            <p className="mt-1 inline-flex items-center gap-1.5 text-xs text-[#b8a895]">
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className="size-3.5">
                <rect x="5" y="10" width="14" height="11" rx="2" stroke="currentColor" strokeWidth="1.7" />
                <path d="M8 10V7a4 4 0 0 1 8 0v3" stroke="currentColor" strokeWidth="1.7" />
              </svg>
              المحادثة مشفرة، ولا تُحفظ الرسائل على خوادمنا.
            </p>
            {status === 'ended' && (
              <p className="mt-1 text-xs text-[#b8a895]">انتقل الطرف الآخر إلى محادثة جديدة.</p>
            )}
            {fingerprint && (
              <details className="mx-auto mt-2 w-fit text-xs text-[#a99a88]">
                <summary className="cursor-pointer">بصمة التشفير</summary>
                <code className="mt-1 block font-mono" dir="ltr">
                  {fingerprint}
                </code>
              </details>
            )}
          </section>
          {messages.length > 0 && (
            <ul
              className="flex flex-col gap-3 pb-5 sm:gap-4 sm:pb-6"
              aria-label="رسائل المحادثة"
              aria-live="polite"
              dir="ltr"
            >
              {messages.map((message) => (
                <li
                  key={message.id}
                  className={`flex ${
                    message.kind === 'system'
                      ? 'justify-center'
                      : message.from === 'me'
                        ? 'justify-end'
                        : 'justify-start'
                  }`}
                >
                  {message.kind === 'system' ? (
                    <p className="max-w-[90%] rounded-full border border-[#3b3025] bg-[#241d16] px-4 py-2 text-center text-xs text-[#c5b5a2]" dir="rtl">
                      {message.text}
                    </p>
                  ) : (
                    <article
                      className={`max-w-[85%] rounded-2xl px-4 py-3 sm:max-w-[70%] ${
                        message.from === 'me'
                          ? 'rounded-br-md bg-[#edc0d8] text-[#24171f]'
                          : 'rounded-bl-md border border-[#3a3027] bg-[#241d17] text-[#eee6dc]'
                      }`}
                      dir="rtl"
                    >
                      {message.kind === 'text' ? (
                        <p className="whitespace-pre-wrap break-words text-sm leading-6">
                          {message.text}
                        </p>
                      ) : (
                        <audio
                          className="w-72 max-w-full"
                          controls
                          preload="metadata"
                          src={message.url}
                          aria-label={`رسالة صوتية من ${message.from === 'me' ? 'أنا' : 'الطرف الآخر'}`}
                          dir="ltr"
                        />
                      )}
                    </article>
                  )}
                </li>
              ))}
            </ul>
          )}
          {messages.length === 0 && <div className="flex-1" />}
        </div>
      </section>

      <footer className="shrink-0 border-t border-[#342b22]">
        {isChatting && (
          <section
            className="mx-auto flex min-h-12 max-w-[820px] flex-wrap items-center justify-center gap-2 px-4 py-2 sm:justify-start sm:px-6"
            aria-label="الرسائل الصوتية"
            aria-live="polite"
          >
            {voiceState === 'locked' && (
              <>
                <span className="text-xs text-[#b8a895]">الرسائل الصوتية مقفلة</span>
                <button
                  type="button"
                  onClick={requestVoice}
                  className="rounded-full border border-[#534331] px-3 py-1.5 text-xs font-medium text-[#ead9c4] transition hover:border-[#f3c74f] focus-visible:outline-2 focus-visible:outline-[#f3c74f]"
                >
                  طلب تفعيل الصوت
                </button>
              </>
            )}
            {voiceState === 'requesting' && (
              <p className="text-xs text-[#d0c0ad]">في انتظار موافقة الطرف الآخر...</p>
            )}
            {voiceState === 'incoming' && (
              <>
                <p className="text-xs text-[#d0c0ad]">الطرف الآخر يريد تفعيل الرسائل الصوتية</p>
                <button
                  type="button"
                  onClick={() => respondVoice(true)}
                  className="rounded-full bg-[#f3c74f] px-3 py-1.5 text-xs font-semibold text-[#271f13]"
                >
                  قبول
                </button>
                <button
                  type="button"
                  onClick={() => respondVoice(false)}
                  className="rounded-full border border-[#534331] px-3 py-1.5 text-xs text-[#ead9c4]"
                >
                  رفض
                </button>
              </>
            )}
            {voiceState === 'declined' && (
              <p className="text-xs text-[#c5b5a2]">
                تم رفض الطلب. لا يمكنك طلب تفعيل الصوت مرة أخرى في هذه المحادثة.
              </p>
            )}
            {voiceState === 'open' && (
              <>
                {recording ? (
                  <>
                    <p className="min-w-28 text-xs text-rose-200" aria-live="off">
                      {recordingStartedAt === null
                        ? 'جارٍ تشغيل الميكروفون...'
                        : `جارٍ التسجيل: ${Math.floor((now - recordingStartedAt) / 1000)} ث`}
                    </p>
                    <button
                      type="button"
                      onClick={() => void stopAndSendVoice()}
                      disabled={recordingStartedAt === null}
                      className="rounded-full bg-[#f3c74f] px-3 py-1.5 text-xs font-semibold text-[#271f13] disabled:opacity-50"
                    >
                      إيقاف وإرسال
                    </button>
                    <button
                      type="button"
                      onClick={() => void cancelRecording()}
                      className="rounded-full border border-[#534331] px-3 py-1.5 text-xs text-[#ead9c4]"
                    >
                      إلغاء
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => void startRecording()}
                      disabled={now < voiceCooldownUntil}
                      className="rounded-full border border-[#534331] px-3 py-1.5 text-xs font-medium text-[#ead9c4] transition hover:border-[#f3c74f] disabled:opacity-50"
                    >
                      تسجيل رسالة صوتية
                    </button>
                    {now < voiceCooldownUntil && (
                      <span className="text-xs text-[#a99a88]">
                        بعد {Math.ceil((voiceCooldownUntil - now) / 1000)} ث
                      </span>
                    )}
                  </>
                )}
              </>
            )}
          </section>
        )}

        <div className="mx-auto max-w-[820px] px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-2 sm:px-6 sm:pb-4">
          {isChatting ? (
            <form
              className="flex items-center gap-2 sm:gap-3"
              onSubmit={async (event) => {
                event.preventDefault();
                if (await send(text)) setText('');
              }}
              dir="ltr"
            >
              <button
                type="button"
                onClick={requestSkip}
                aria-label={skipConfirming ? 'تأكيد تخطي المحادثة' : 'تخطي المحادثة'}
                className={`relative isolate flex h-12 shrink-0 items-center gap-2 overflow-hidden rounded-xl border px-4 text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f3c74f] ${
                  skipConfirming
                    ? 'border-[#f36c6e] bg-[#f36c6e] text-[#281718]'
                    : 'border-[#40352a] bg-[#241d17] text-[#e4d7c8] hover:bg-[#30271e]'
                }`}
              >
                <span className="relative z-10">{skipConfirming ? 'Sure?' : 'Skip'}</span>
                <kbd className="relative z-10 rounded border border-current/20 px-1.5 py-0.5 text-[11px] font-normal opacity-80">
                  Esc
                </kbd>
                {skipConfirming && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-y-0 left-0 -z-0 bg-[#c64e53]/70 transition-[width] duration-200"
                    style={{ width: `${skipProgress}%` }}
                  />
                )}
              </button>
              <input
                aria-label="اكتب رسالتك"
                autoComplete="off"
                className="min-w-0 flex-1 rounded-xl border border-[#766858] bg-[#241d17] px-4 py-3 text-sm text-[#f0e7dc] outline-none placeholder:text-[#a99a88] focus:border-[#eee0d0] focus:ring-1 focus:ring-[#eee0d0]"
                value={text}
                onChange={(event) => setText(event.target.value)}
                placeholder="اكتب شيئًا..."
                dir="auto"
              />
              <button
                type="submit"
                disabled={!text.trim()}
                aria-label="إرسال الرسالة"
                className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-[#f3c74f] text-[#271f13] transition hover:bg-[#ffda66] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-[#fff0c1]"
              >
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className="size-5">
                  <path d="m4 5 16 7-16 7 3-7-3-7Zm3 7h13" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
            </form>
          ) : (
            <button
              type="button"
              onClick={findPartner}
              disabled={busy}
              className="flex h-14 w-full items-center justify-center gap-3 rounded-xl bg-[#f3c74f] px-5 text-base font-semibold text-[#281f12] transition hover:bg-[#ffda66] disabled:cursor-wait disabled:opacity-70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ffe8a6]"
            >
              {busy ? (
                <>
                  <span className="size-4 animate-spin rounded-full border-2 border-[#66501e] border-t-transparent" />
                  {status === 'searching' ? 'جاري البحث عن شخص...' : 'جارٍ تأمين المحادثة...'}
                </>
              ) : status === 'ended' ? (
                <>
                  ابدأ محادثة جديدة
                  <kbd className="rounded border border-[#856824]/40 px-1.5 py-0.5 text-xs font-normal">
                    Esc
                  </kbd>
                </>
              ) : (
                <>
                  ابدأ محادثة
                  <kbd className="rounded border border-[#856824]/40 px-1.5 py-0.5 text-xs font-normal">
                    Esc
                  </kbd>
                </>
              )}
            </button>
          )}
        </div>
      </footer>
    </main>
  );
}
