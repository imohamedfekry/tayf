'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  RiChat3Line,
  RiChatSmile2Line,
  RiCloseLine,
  RiContactsBook2Line,
  RiDeleteBinLine,
  RiLockLine,
  RiMicLine,
  RiMicOffLine,
  RiSendPlane2Line,
  RiShakeHandsLine,
} from '@remixicon/react';
import { Avatar } from '@/components/base/avatar/avatar';
import { Chip } from '@/components/base/badges/chip';
import { Counter } from '@/components/base/badges/counter';
import { StatusDot } from '@/components/base/badges/status-dot';
import { Button } from '@/components/base/buttons/button';
import { CloseButton } from '@/components/base/buttons/close-button';
import { Divider } from '@/components/base/divider/divider';
import {
  Dropdown,
  DropdownGroup,
  DropdownItem,
  DropdownPopover,
  DropdownTrigger,
} from '@/components/base/dropdown/dropdown';
import { Notification } from '@/components/base/notification/notification';
import { Kbd } from '@/components/base/kbd/kbd';
import { Spinner } from '@/components/base/spinner/spinner';
import { TextareaBase } from '@/components/base/textarea/textarea';
import { ThemeToggle } from '@/components/application/theme/theme-toggle';
import VoicePill from '@/components/VoicePill';
import VoiceMessagePlayer from '@/components/VoiceMessagePlayer';
import TypingIndicator from '@/components/TypingIndicator';
import VoiceRecordingIndicator from '@/components/VoiceRecordingIndicator';
import { useChat } from '../../lib/chat/chat-store';
import type { Status } from '../../lib/chat/chat-store';
import { countryFlagUrl, countryNameAr } from '../../lib/geo/country';
import { cx } from '@/utils/cx';

const SKIP_CONFIRM_MS = 4000;

const statusLabels: Record<Status, string> = {
  idle: 'جاهز',
  searching: 'جاري البحث',
  handshaking: 'تأمين الاتصال',
  chatting: 'متصل',
  reconnecting: 'استعادة الاتصال',
  ended: 'انتهت المحادثة',
};

/** Send arrow that points left in the RTL composer, like the reference bar. */
function SendIcon({
  className,
  ...props
}: {
  className?: string;
  'aria-hidden'?: boolean | 'true' | 'false';
}) {
  return (
    <RiSendPlane2Line {...props} className={cx('-scale-x-100', className)} />
  );
}

const statusDotColors: Record<Status, 'green' | 'yellow' | 'indigo'> = {
  idle: 'indigo',
  searching: 'yellow',
  handshaking: 'yellow',
  chatting: 'green',
  reconnecting: 'yellow',
  ended: 'indigo',
};

export default function ChatView({
  autoStart = false,
  onHome,
}: {
  /** Start matching as soon as the view opens (used from the landing page). */
  autoStart?: boolean;
  /** Called instead of navigating when the brand is pressed. */
  onHome?: () => void;
}) {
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
    peerCountry,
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
  const keepDismissable =
    keepState.kind === 'available' ||
    keepState.kind === 'requesting' ||
    keepState.kind === 'declined';
  const showKeepPanel =
    hasKeepPanel &&
    keepPanelVisible &&
    !(keepDismissable && keepPromptDismissed);
  const hasVoiceBanner =
    isChatting &&
    (voiceState === 'requesting' ||
      voiceState === 'declined' ||
      (voiceState === 'open' && now < voiceCooldownUntil) ||
      voiceRequestOpen ||
      voiceState === 'incoming');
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

  const autoStarted = useRef(false);
  useEffect(() => {
    if (!autoStart || autoStarted.current) return;
    autoStarted.current = true;
    findPartner();
  }, [autoStart, findPartner]);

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
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (!(event.target instanceof HTMLTextAreaElement)) return;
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
  }, [keepOffer?.roomId, keepState.kind]);

  useEffect(() => {
    // Close the local prompt when the chat ends or when the voice state moves
    // on (for example the peer's request replaces our own prompt).
    if (!isChatting || voiceState !== 'locked') setVoiceRequestOpen(false);
  }, [isChatting, voiceState]);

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

  const peerCountryName = countryNameAr(peerCountry);
  const peerFlagUrl = countryFlagUrl(peerCountry);
  const headline =
    status === 'ended'
      ? 'كنت تتحدث مع شخص مجهول'
      : isChatting
        ? peerCountryName && peerFlagUrl
          ? (
              <>
                أنت الآن في محادثة مع شخص من{' '}
                <span className="chat-country">
                  <img
                    className="chat-country-flag"
                    src={peerFlagUrl}
                    alt=""
                    width={24}
                    height={17}
                  />
                  <span>{peerCountryName}</span>
                </span>
                . يمكنك البدء بالتحية!
              </>
            )
          : 'أنت الآن تتحدث مع شخص غريب، قل مرحبًا!'
        : 'دردشة عشوائية، لحظات وتبدأ حكاية جديدة';

  const skipControl = (
    <Button
      variant="ghost"
      size="medium"
      onClick={requestSkip}
      aria-label={skipConfirming ? 'تأكيد تخطي المحادثة' : 'تخطي المحادثة'}
      aria-pressed={skipConfirming}
      className={cx(
        'chat-skip-button h-12 shrink-0 gap-2',
        skipConfirming && 'is-confirming',
      )}
    >
      <Kbd>Esc</Kbd>
      <span dir="auto">{skipConfirming ? 'متأكد؟' : 'تخطي'}</span>
      {skipConfirming && (
        <span aria-hidden="true" className="chat-skip-progress" />
      )}
    </Button>
  );

  const keepPanel = (
    <section
      className={cx('chat-keep-panel', `is-${keepState.kind}`)}
      aria-live="polite"
    >
      {keepState.kind === 'available' && (
        <>
          <div className="chat-keep-copy">
            <p className="chat-keep-title">محادثة أخرى مع هذا الشخص؟</p>
            <p className="chat-keep-sub">
              يمكنك الطلب الآن، أو من السجل خلال 15 دقيقة.
            </p>
          </div>
          <Button
            variant="primary"
            size="medium"
            leadingIcon={RiShakeHandsLine}
            onClick={requestKeep}
            className="chat-keep-pill rounded-full"
          >
            البقاء على تواصل
          </Button>
          <CloseButton
            size="md"
            onClick={() => setKeepPromptDismissed(true)}
            aria-label="إغلاق عرض البقاء على تواصل"
            title="إغلاق"
          />
        </>
      )}
      {keepState.kind === 'requesting' && (
        <>
          <p className="chat-keep-copy chat-keep-line">
            <RiShakeHandsLine className="chat-keep-icon" aria-hidden />
            <span>
              طلبت البقاء على تواصل. إذا وافق الشخص الآخر، الآن أو عندما يفتح
              الموقع مرة أخرى، فسيظهر ضمن الأصدقاء.
            </span>
          </p>
          <CloseButton
            size="md"
            onClick={() => setKeepPromptDismissed(true)}
            aria-label="إخفاء طلب البقاء على تواصل"
            title="إخفاء"
          />
        </>
      )}
      {keepState.kind === 'incoming' && (
        <>
          <p className="chat-keep-copy chat-keep-line">
            <RiShakeHandsLine className="chat-keep-icon" aria-hidden />
            <span>الطرف الآخر يريد البقاء على تواصل. هل توافق؟</span>
          </p>
          <div className="chat-keep-actions">
            <Button
              variant="primary"
              size="medium"
              className="chat-keep-pill rounded-full"
              onClick={() => respondKeep(true)}
            >
              موافقة
            </Button>
            <Button
              variant="secondary"
              size="medium"
              className="chat-keep-pill rounded-full"
              onClick={() => respondKeep(false)}
            >
              ليس الآن
            </Button>
          </div>
        </>
      )}
      {keepState.kind === 'declined' && (
        <>
          <p className="chat-keep-copy chat-keep-line">
            <span>لم يوافق الطرف الآخر على البقاء على تواصل.</span>
          </p>
          <CloseButton
            size="md"
            onClick={() => setKeepPromptDismissed(true)}
            aria-label="إغلاق عرض البقاء على تواصل"
            title="إغلاق"
          />
        </>
      )}
      {keepState.kind === 'confirmed' && (
        <p className="chat-keep-copy chat-keep-line">
          <Spinner size="sm" aria-hidden />
          <span>
            تمت الموافقة. جارٍ التحقق من جهة الاتصال وحفظها على هذا الجهاز…
          </span>
        </p>
      )}
    </section>
  );

  const startLabel = busy
    ? status === 'searching'
      ? 'جاري البحث عن شخص…'
      : status === 'reconnecting'
        ? 'جارٍ استعادة الاتصال…'
        : 'جارٍ تأمين المحادثة…'
    : status === 'ended'
      ? 'ابدأ محادثة جديدة'
      : 'ابدأ محادثة';

  return (
    <main className="chat-screen flex h-dvh min-h-0 w-full flex-col bg-background-full text-text-primary">
      <header className="chat-topbar shrink-0 bg-background-primary-default">
        <div className="chat-topbar-inner mx-auto flex min-h-16 w-full max-w-3xl items-center justify-between gap-4 px-4">
          <a
            href="/"
            onClick={(event) => {
              if (!onHome) return;
              event.preventDefault();
              leave();
              onHome();
            }}
            aria-label="طيف - الصفحة الرئيسية"
            className="chat-brand inline-flex items-center gap-2 text-text-primary no-underline"
          >
            <Avatar size="md" initials="ط" color="blue" />
            <span className="text-title-3-semibold">طيف</span>
          </a>

          <div className="chat-topbar-actions flex items-center gap-2">
            <div
              className="chat-status flex items-center gap-1.5 text-body-medium text-text-secondary"
              aria-live="polite"
              data-status={status}
              data-testid="chat-status"
            >
              <StatusDot color={statusDotColors[status]} />
              <span>{statusLabels[status]}</span>
            </div>

            {isChatting && (
              <Button
                variant="ghost"
                size="small"
                iconOnly
                leadingIcon={RiCloseLine}
                onClick={leave}
                aria-label="إنهاء المحادثة"
                title="إنهاء المحادثة"
              />
            )}

            <ThemeToggle collapsed />
          </div>
        </div>
        <Divider />
      </header>

      <div className="chat-feed-shell relative flex min-h-0 flex-1 flex-col">
        <section
          ref={messageScroller}
          onScroll={(event) => {
            const element = event.currentTarget;
            keepMessagesAtBottom.current =
              element.scrollHeight - element.scrollTop - element.clientHeight <
              100;
          }}
          className="chat-feed min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 [scrollbar-width:thin]"
        >
          <div
            className={cx(
              'chat-feed-inner mx-auto flex min-h-full w-full max-w-3xl flex-col gap-6 pb-10',
              messages.length === 0 && 'is-empty',
            )}
            dir="rtl"
          >
            <section
              className={cx(
                'chat-intro flex flex-col items-center gap-2 text-center',
                messages.length === 0
                  ? 'is-empty flex-1 justify-center py-10'
                  : 'py-6',
              )}
            >
              {messages.length === 0 && (
                <span
                  className="chat-empty-mark mb-2 grid size-14 place-items-center rounded-2xl bg-background-secondary-default text-accent-500"
                  aria-hidden="true"
                >
                  <RiChat3Line className="size-7" />
                </span>
              )}
              <h1 className="chat-headline max-w-[42ch] text-title-1-semibold text-text-primary">
                {headline}
              </h1>
              <p className="chat-kindness text-body-medium text-text-secondary">
                {isChatting
                  ? 'المعاملة الطيبة أولاً، ومعلوماتك الشخصية لك وحدك.'
                  : 'كن لطيفًا، وحافظ على خصوصيتك.'}
              </p>
              <p className="chat-privacy mt-1 flex max-w-[62ch] items-center justify-center gap-2 text-caption-1-medium text-text-tertiary">
                <RiLockLine className="size-4 shrink-0" aria-hidden />
                <span>
                  {isChatting
                    ? 'تشفير تام بين الطرفين. لا تحفظ الرسائل على خوادمنا أبداً.'
                    : 'المحادثة مشفرة، ولا تُحفظ الرسائل على خوادمنا.'}
                </span>
              </p>
              {showKeepPanel && messages.length === 0 && keepPanel}
              {status === 'ended' && (
                <p className="chat-ended mt-1 text-body-regular text-text-tertiary">
                  انتقل الطرف الآخر إلى محادثة جديدة.
                </p>
              )}
            </section>

            {messages.length > 0 && (
              <ul
                className="chat-messages m-0 flex list-none flex-col gap-4 p-0"
                aria-label="رسائل المحادثة"
                aria-live="polite"
                dir="ltr"
              >
                {messages.map((message) => (
                  <li
                    key={message.id}
                    className={cx(
                      'chat-message-row flex w-full min-w-0',
                      message.kind === 'system'
                        ? 'is-system justify-center'
                        : message.from === 'me'
                          ? 'is-mine justify-end'
                          : 'is-peer justify-start',
                    )}
                  >
                    {message.kind === 'system' ? (
                      <Chip
                        variant="caption"
                        color="soft"
                        className="chat-system-message max-w-[90%] whitespace-normal text-center"
                      >
                        {message.text}
                      </Chip>
                    ) : (
                      <article
                        className={cx(
                          'chat-message w-fit min-w-0 max-w-[min(80%,38rem)] overflow-wrap-anywhere px-4 py-2.5 text-body-regular shadow-xs',
                          message.from === 'me' ? 'is-mine' : 'is-peer',
                          message.kind === 'voice' && 'is-voice',
                          message.from === 'me'
                            ? 'rounded-2xl rounded-br-md border border-transparent bg-accent-500 text-[color:var(--tayf-on-accent)]'
                            : 'rounded-2xl rounded-bl-md border border-border-button-default bg-background-primary-default text-text-primary',
                        )}
                        dir="rtl"
                      >
                        {message.kind === 'text' ? (
                          <p
                            className="m-0 max-w-[65ch] whitespace-pre-wrap break-words"
                            dir="auto"
                          >
                            {message.text}
                          </p>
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

      {hasVoiceBanner && (
        <div className="chat-voice-bar mx-auto flex w-full max-w-3xl shrink-0 flex-col gap-2 px-4 pb-3">
          {isChatting && voiceState === 'requesting' && (
            <Notification
              status="information"
              icon={RiMicLine}
              title="طلب تفعيل الرسائل الصوتية"
              description="في انتظار موافقة الطرف الآخر…"
              dismissible={false}
              className="chat-voice-tools pe-4"
            />
          )}
          {isChatting && voiceState === 'declined' && (
            <Notification
              status="error"
              icon={RiMicOffLine}
              title="تم رفض طلب الصوت"
              description="لا يمكنك طلب تفعيل الرسائل الصوتية مرة أخرى في هذه المحادثة."
              dismissible={false}
              className="chat-voice-tools pe-4"
            />
          )}
          {isChatting &&
            voiceState === 'open' &&
            now < voiceCooldownUntil && (
              <Notification
                status="success"
                icon={RiMicLine}
                title="الرسائل الصوتية مفعّلة"
                description={`يمكنك التسجيل بعد ${Math.ceil(
                  (voiceCooldownUntil - now) / 1000,
                )} ث`}
                dismissible={false}
                className="chat-voice-tools pe-4"
              />
            )}
          {isChatting && (voiceRequestOpen || voiceState === 'incoming') && (
            <div
              className="chat-voice-confirm flex w-full flex-wrap items-center justify-between gap-3 rounded-2xl border border-border-button-default bg-background-secondary-default px-4 py-3"
              role="group"
              aria-label="تفعيل الرسائل الصوتية"
              aria-live="polite"
              dir="rtl"
            >
              {voiceState === 'incoming' ? (
                <>
                  <p className="chat-voice-confirm-text text-body-medium text-text-primary">
                    الطرف الآخر يريد تفعيل الرسائل الصوتية. هل توافق؟
                  </p>
                  <div className="chat-voice-confirm-actions flex items-center gap-2 max-sm:w-full">
                    <Button
                      variant="primary"
                      size="small"
                      className="max-sm:flex-1"
                      onClick={() => respondVoice(true)}
                    >
                      قبول
                    </Button>
                    <Button
                      variant="secondary"
                      size="small"
                      className="max-sm:flex-1"
                      onClick={() => respondVoice(false)}
                    >
                      رفض
                    </Button>
                  </div>
                </>
              ) : (
                <>
                  <p className="chat-voice-confirm-text text-body-medium text-text-primary">
                    تفعيل الرسائل الصوتية؟ يبدأ التسجيل فقط بعد موافقتكما.
                  </p>
                  <div className="chat-voice-confirm-actions flex items-center gap-2 max-sm:w-full">
                    <Button
                      variant="primary"
                      size="small"
                      className="max-sm:flex-1"
                      onClick={() => {
                        requestVoice();
                        setVoiceRequestOpen(false);
                      }}
                    >
                      أرسل الطلب
                    </Button>
                    <Button
                      variant="secondary"
                      size="small"
                      className="max-sm:flex-1"
                      onClick={() => setVoiceRequestOpen(false)}
                    >
                      ليس الآن
                    </Button>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      )}

      <footer className="chat-footer z-10 shrink-0 bg-background-full px-3 pb-[max(8px,env(safe-area-inset-bottom))] pt-2 text-text-primary">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-2">
          {pendingContactInvite && (
            <section
              className="flex w-full flex-col gap-3 rounded-2xl border border-border-button-default bg-background-secondary-default p-3 sm:flex-row sm:items-center sm:justify-between"
              aria-live="polite"
            >
              <p className="text-body-medium text-text-primary">
                هناك دعوة محادثة جديدة.
              </p>
              <div className="chat-keep-actions flex flex-wrap items-center gap-2">
                <Button
                  variant="primary"
                  size="small"
                  className="flex-1 sm:flex-none"
                  onClick={() => respondContactInvite(true)}
                >
                  قبول الدعوة
                </Button>
                <Button
                  variant="secondary"
                  size="small"
                  className="flex-1 sm:flex-none"
                  onClick={() => respondContactInvite(false)}
                >
                  رفض
                </Button>
              </div>
            </section>
          )}

          <div className="chat-compose-shell mx-auto w-full max-w-3xl">
            {isChatting ? (
              voiceDraft ? (
                <>
                  <div
                    className="chat-compose-form flex w-full items-center gap-2"
                    dir="ltr"
                  >
                    {skipControl}
                    <div
                      className="chat-voice-draft flex min-h-12 min-w-0 flex-1 items-center gap-2 rounded-2xl border border-border-button-default bg-background-primary-default p-2 shadow-xs"
                      dir="ltr"
                      role="group"
                      aria-label="معاينة الرسالة الصوتية"
                    >
                      <Button
                        variant="secondary"
                        size="medium"
                        iconOnly
                        className="size-10 shrink-0 rounded-full"
                        leadingIcon={RiDeleteBinLine}
                        onClick={discardVoicePreview}
                        disabled={sendingVoice}
                        aria-label="حذف التسجيل"
                      />
                      <div className="min-w-0 flex-1">
                        <VoiceMessagePlayer
                          key={voiceDraft.previewUrl}
                          src={voiceDraft.previewUrl}
                          durationMs={voiceDraft.durationMs}
                          label="معاينة الرسالة الصوتية"
                          variant="draft"
                          disabled={sendingVoice}
                        />
                      </div>
                      <Button
                        variant="primary"
                        size="medium"
                        iconOnly
                        className="size-10 shrink-0 rounded-2lg"
                        leadingIcon={RiSendPlane2Line}
                        onClick={() => void sendVoicePreview()}
                        disabled={sendingVoice}
                        aria-label="إرسال الرسالة الصوتية"
                        aria-busy={sendingVoice}
                      />
                    </div>
                  </div>
                  {previewError && (
                    <p
                      className="chat-send-error mt-2 text-center text-caption-1-medium text-text-error-primary"
                      role="alert"
                    >
                      {previewError}
                    </p>
                  )}
                </>
              ) : voicePreparing ? (
                <div
                  className="chat-compose-form flex w-full items-center gap-2"
                  dir="ltr"
                >
                  {skipControl}
                  <div
                    className="chat-voice-preparing flex h-12 min-w-0 flex-1 items-center gap-2 rounded-2xl border border-border-button-default bg-background-primary-default px-4 text-body-medium text-text-secondary"
                    role="status"
                    aria-live="polite"
                  >
                    <Spinner size="sm" aria-hidden />
                    <span>جارٍ تجهيز معاينة الرسالة الصوتية…</span>
                  </div>
                </div>
              ) : (
                <>
                  <form
                    className="chat-compose-form flex w-full items-end gap-2"
                    dir="rtl"
                    onSubmit={async (event) => {
                      event.preventDefault();
                      await sendMessage();
                    }}
                  >
                    <div
                      className={cx(
                        'chat-input-bar relative flex min-h-12 min-w-0 flex-1 items-end gap-1 p-1 transition-colors',
                        recording && 'is-recording',
                      )}
                      dir="rtl"
                      onKeyDown={handleInputKeyDown}
                    >
                      {/* The mic keeps the first DOM slot in both states so React
                          reuses the same VoicePill instance while recording. */}
                      {voiceState === 'open' ? (
                        <VoicePill
                          active={recording}
                          disabled={
                            recording
                              ? false
                              : now < voiceCooldownUntil || voicePreparing
                          }
                          className="chat-mic"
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
                        <Button
                          variant="secondary"
                          size="medium"
                          iconOnly
                          className="chat-mic size-10 shrink-0 rounded-full"
                          leadingIcon={
                            voiceState === 'locked' ? RiMicLine : RiMicOffLine
                          }
                          onClick={() => setVoiceRequestOpen(true)}
                          disabled={voiceState !== 'locked'}
                          aria-label={
                            voiceState === 'locked'
                              ? 'طلب تفعيل الرسائل الصوتية'
                              : 'الرسائل الصوتية غير متاحة'
                          }
                          aria-expanded={voiceRequestOpen}
                          aria-busy={voiceState === 'requesting'}
                        />
                      )}
                      {recording ? (
                        <Button
                          variant="secondary"
                          size="medium"
                          className="chat-recording-cancel h-10 shrink-0 rounded-full px-3"
                          leadingIcon={RiCloseLine}
                          onClick={() => void cancelRecording()}
                          aria-label="إلغاء التسجيل"
                          title="إلغاء التسجيل"
                        >
                          <span className="max-sm:hidden">إلغاء</span>
                        </Button>
                      ) : (
                        <>
                          <TextareaBase
                            aria-label="اكتب رسالتك"
                            autoComplete="off"
                            className="chat-input"
                            fieldClassName="chat-input-field min-w-0 flex-1 bg-transparent p-0 ring-0"
                            rows={1}
                            maxRows={6}
                            autoResize
                            resize="none"
                            disabled={voicePreparing}
                            value={text}
                            onChange={handleTextChange}
                            placeholder="اكتب شيئًا…"
                            dir="rtl"
                          />
                          {text.trim() && (
                            <Button
                              type="submit"
                              variant="primary"
                              size="medium"
                              iconOnly
                              className="chat-send-button size-10 shrink-0 rounded-full"
                              leadingIcon={SendIcon}
                              aria-label="إرسال الرسالة"
                            />
                          )}
                        </>
                      )}
                    </div>
                    {skipControl}
                  </form>
                  {sendError && (
                    <p
                      className="chat-send-error mt-2 text-center text-caption-1-medium text-text-error-primary"
                      role="alert"
                    >
                      تعذر إرسال الرسالة. اضغط على زر الإرسال للمحاولة مجددًا.
                    </p>
                  )}
                </>
              )
            ) : (
              <div className="mx-auto flex w-full max-w-md flex-col items-center gap-2">
                <Button
                  variant="primary"
                  size="medium"
                  onClick={findPartner}
                  disabled={busy}
                  aria-busy={busy}
                  leadingIcon={busy ? undefined : RiChatSmile2Line}
                  className="chat-start-button h-12 w-full gap-2 rounded-full text-body-semibold"
                >
                  <span className="inline-flex items-center gap-2">
                    {busy && (
                      <Spinner
                        size="sm"
                        aria-hidden
                        className="text-current"
                      />
                    )}
                    <span>{startLabel}</span>
                  </span>
                </Button>
              </div>
            )}
          </div>

          {contacts.length > 0 && (
            <div className="chat-contacts flex justify-center">
              <Dropdown>
                <DropdownTrigger className="inline-flex items-center gap-2 rounded-lg px-2 py-1.5 text-body-medium text-text-secondary transition-colors hover:bg-background-secondary-hover hover:text-text-primary">
                  <RiContactsBook2Line className="size-4" aria-hidden />
                  <span>جهات الاتصال المحفوظة</span>
                  <Counter color="neutral">{contacts.length}</Counter>
                  {onlineContactIds.size > 0 && (
                    <span className="text-caption-1-medium text-text-tertiary">
                      {onlineContactIds.size} متصل الآن
                    </span>
                  )}
                </DropdownTrigger>
                <DropdownPopover
                  aria-label="جهات الاتصال المحفوظة"
                  placement="top start"
                  variant="compact"
                  className="w-72"
                >
                  <DropdownGroup label="جهات الاتصال المحفوظة">
                    {contacts.map((contact) => {
                      const online = onlineContactIds.has(contact.id);
                      const canInvite = online && !busy && !isChatting;
                      return (
                        <DropdownItem
                          key={contact.id}
                          onSelect={() => {
                            if (canInvite) void inviteContact(contact.id);
                          }}
                          className={cx(
                            'w-full justify-between',
                            !canInvite && 'cursor-default opacity-60',
                          )}
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <Avatar
                              size="sm"
                              initials={(contact.nickname || '؟')
                                .trim()
                                .charAt(0)}
                              color={online ? 'blue' : 'neutral'}
                            />
                            <span className="truncate text-body-medium text-text-primary">
                              {contact.nickname || 'جهة اتصال'}
                            </span>
                          </span>
                          <span className="flex shrink-0 items-center gap-2">
                            <Chip
                              variant="caption"
                              color={online ? 'lime' : 'neutral'}
                            >
                              {online ? 'متصل' : 'غير متصل'}
                            </Chip>
                            {canInvite && (
                              <span className="text-caption-1-semibold text-accent-600">
                                دعوة
                              </span>
                            )}
                          </span>
                        </DropdownItem>
                      );
                    })}
                  </DropdownGroup>
                </DropdownPopover>
              </Dropdown>
            </div>
          )}
        </div>
      </footer>
    </main>
  );
}
