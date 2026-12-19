import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Tayf',
  description: 'A minimal foundation for Tayf.',
};

const language = process.env.NEXT_PUBLIC_LANG ?? 'ar';
const direction = process.env.NEXT_PUBLIC_DIR === 'ltr' ? 'ltr' : 'rtl';

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang={language} dir={direction}>
      <body>{children}</body>
    </html>
  );
}
