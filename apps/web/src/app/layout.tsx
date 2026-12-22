import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { Inter, Noto_Sans_Arabic } from 'next/font/google';
import { DirectionProvider } from '@/components/foundations/direction/direction';
import '@/styles/globals.css';
import '@/styles/tayf.css';

export const metadata: Metadata = {
  title: 'طيف — Tayf',
  description: 'دردشة عشوائية مجهولة وآمنة.',
};

const inter = Inter({
  variable: '--font-inter',
  subsets: ['latin'],
  axes: ['opsz'],
});

const arabic = Noto_Sans_Arabic({
  variable: '--font-arabic',
  subsets: ['arabic'],
});

const language = process.env.NEXT_PUBLIC_LANG ?? 'ar';
const direction = process.env.NEXT_PUBLIC_DIR === 'ltr' ? 'ltr' : 'rtl';

// Dark is the default theme; only an explicit light choice turns it off.
const themeScript =
  '(function(){try{var stored=localStorage.getItem("boardui:theme");var dark=stored!=="light";document.documentElement.classList.toggle("dark",dark)}catch(e){document.documentElement.classList.add("dark")}})();';

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const nonce = (await headers()).get('x-nonce') ?? undefined;

  return (
    <html
      lang={language}
      dir={direction}
      className={`${inter.variable} ${arabic.variable} dark h-full antialiased`}
      suppressHydrationWarning
    >
      <head>
        <script
          nonce={nonce}
          dangerouslySetInnerHTML={{ __html: themeScript }}
        />
      </head>
      <body className="min-h-full bg-background-full font-sans text-text-primary">
        <DirectionProvider locale={language}>{children}</DirectionProvider>
      </body>
    </html>
  );
}
