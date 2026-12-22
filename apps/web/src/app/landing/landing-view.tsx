'use client';

import {
  RiArrowLeftLine,
  RiChat3Line,
  RiLock2Line,
  RiSkipForwardLine,
} from '@remixicon/react';
import { Avatar } from '@/components/base/avatar/avatar';
import { StatusDot } from '@/components/base/badges/status-dot';
import { Button } from '@/components/base/buttons/button';
import { ThemeToggle } from '@/components/application/theme/theme-toggle';
import { countryFlagUrl } from '@/lib/geo/country';

const promises = [
  { icon: RiChat3Line, label: 'نص فقط، بدون تسجيل' },
  { icon: RiLock2Line, label: 'تشفير تام بين الطرفين' },
  { icon: RiSkipForwardLine, label: 'تخطَّ متى شئت' },
];

const faqs = [
  {
    question: 'ما هو طيف؟',
    answer:
      'موقع مجاني يجمع غريبين في محادثة واحدة. اضغط ابدأ ويتم وصلك بشخص عشوائي متصل الآن، من أي مكان في العالم.',
  },
  {
    question: 'هل أحتاج إلى حساب؟',
    answer: 'لا. بدون تسجيل، وبدون اسم، وبدون ملف شخصي. افتح الصفحة واضغط ابدأ وقل مرحبًا.',
  },
  {
    question: 'هل تُحفظ محادثاتي؟',
    answer:
      'لا. الرسائل مشفّرة بين الطرفين ولا تُحفظ على خوادمنا. المحادثة تبقى على جهازك فقط، وتنتهي عندما تغادر.',
  },
  {
    question: 'كم تستمر المحادثة؟',
    answer:
      'حتى يغادر أحد الطرفين أو يضغط تخطَّ. اضغط تخطَّ في أي وقت لتنتقل إلى شخص جديد.',
  },
  {
    question: 'ماذا لو كان الطرف الآخر غير لائق؟',
    answer: 'اضغط تخطَّ واترك المحادثة فورًا. لا يوجد ما يربطك بالطرف الآخر بعد انتهاء المحادثة.',
  },
  {
    question: 'من يمكنه الاستخدام؟',
    answer: 'للبالغين فقط: يجب أن يكون عمرك 18 سنة أو أكثر.',
  },
];

function ChatPreview() {
  return (
    <div className="landing-preview w-full max-w-md rounded-3xl border border-border-button-default bg-background-primary-default p-4 shadow-2xl">
      <div className="flex items-center gap-2 px-1 pb-4">
        <Avatar size="sm" initials="؟" color="neutral" />
        <StatusDot color="green" />
        <p className="whitespace-nowrap text-body-medium text-text-secondary">
          شخص من{' '}
          <span className="inline-flex items-center gap-1.5 align-middle">
            <img
              className="chat-country-flag"
              src={countryFlagUrl('EG') ?? undefined}
              alt=""
              width={24}
              height={17}
            />
            <span className="text-text-primary">مصر</span>
          </span>
        </p>
      </div>

      <div className="flex flex-col gap-2">
        <p className="max-w-[85%] self-start rounded-2xl rounded-ss-sm bg-background-secondary-default px-4 py-2.5 text-body-regular text-text-primary">
          أهلًا! من أي بلد أنت؟
        </p>
        <p className="max-w-[85%] self-end rounded-2xl rounded-se-sm bg-accent-500 px-4 py-2.5 text-body-regular text-[var(--tayf-on-accent)]">
          من مصر. وأنت؟
        </p>
        <p className="max-w-[85%] self-start rounded-2xl rounded-ss-sm bg-background-secondary-default px-4 py-2.5 text-body-regular text-text-primary">
          من كندا. تشعر بالملل أيضًا؟
        </p>
        <p
          className="mt-2 flex w-12 items-center justify-center gap-1 self-start rounded-full bg-background-secondary-default px-3 py-2"
          aria-hidden="true"
        >
          <span className="size-1.5 rounded-full bg-text-tertiary" />
          <span className="size-1.5 rounded-full bg-text-tertiary" />
          <span className="size-1.5 rounded-full bg-text-tertiary" />
        </p>
      </div>
    </div>
  );
}

export function LandingView({ onStart }: { onStart: () => void }) {
  return (
    <main className="landing flex min-h-dvh w-full flex-col bg-background-full text-text-primary">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-6 py-5">
        <div className="inline-flex items-center gap-2">
          <Avatar size="md" initials="ط" color="blue" />
          <span className="text-title-3-semibold">طيف</span>
        </div>
        <ThemeToggle collapsed />
      </header>

      <section className="mx-auto grid w-full max-w-6xl gap-12 px-6 pb-20 pt-8 lg:grid-cols-2 lg:items-center lg:gap-16 lg:pt-14">
        <div className="flex flex-col items-start">
          <h1 className="text-display-3-semibold sm:text-display-2-semibold lg:text-display-1-semibold">
            غريبان.
            <br />
            <span className="text-accent-500">محادثة واحدة.</span>
          </h1>
          <p className="mt-5 max-w-[46ch] text-title-3-regular text-text-secondary">
            اضغط ابدأ وستتحدث مع شخص جديد، من أي مكان في العالم. بدون حساب، وبدون ملف
            شخصي، ورسائلك لا تُحفظ أبدًا.
          </p>

          <Button
            size="medium"
            onClick={onStart}
            className="mt-8 h-12 gap-2 rounded-full px-6 text-body-semibold"
          >
            <span className="inline-flex items-center gap-2">
              ابدأ الدردشة
              <RiArrowLeftLine className="size-5" aria-hidden />
            </span>
          </Button>

          <p className="mt-3 text-caption-1-medium text-text-tertiary">
            للبالغين فقط (18+). بالبدء أنت توافق على احترام الطرف الآخر.
          </p>

          <ul className="mt-8 flex flex-col gap-3 text-body-medium text-text-secondary">
            {promises.map(({ icon: Icon, label }) => (
              <li key={label} className="flex items-center gap-2.5">
                <Icon className="size-4 text-foreground-icon-secondary" aria-hidden />
                <span>{label}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="flex justify-center lg:justify-end">
          <ChatPreview />
        </div>
      </section>

      <section className="border-t border-separator-border">
        <div className="mx-auto w-full max-w-6xl px-6 py-16">
          <h2 className="text-title-1-semibold">أسئلة</h2>
          <div className="mt-8 grid gap-x-12 gap-y-8 md:grid-cols-2">
            {faqs.map(({ question, answer }) => (
              <div key={question}>
                <h3 className="text-title-3-semibold">{question}</h3>
                <p className="mt-2 text-body-regular text-text-secondary">{answer}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <footer className="mt-auto border-t border-separator-border">
        <div className="mx-auto flex w-full max-w-6xl flex-col items-center justify-between gap-2 px-6 py-6 text-caption-1-medium text-text-tertiary sm:flex-row">
          <p>الرسائل تمر بين الطرفين ولا تُحفظ أبدًا.</p>
          <p>طيف — محادثات مجهولة وآمنة.</p>
        </div>
      </footer>
    </main>
  );
}
