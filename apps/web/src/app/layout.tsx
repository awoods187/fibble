import type { Metadata, Viewport } from 'next';
import { Geist, Geist_Mono } from 'next/font/google';
import { connection } from 'next/server';
import type { ReactNode } from 'react';
import { ServiceWorker } from '@/components/ServiceWorker';
import './globals.css';

const geistSans = Geist({ subsets: ['latin'], variable: '--font-geist-sans' });
const geistMono = Geist_Mono({ subsets: ['latin'], variable: '--font-geist-mono' });

export const metadata: Metadata = {
  title: 'Fibble — Two truths. One fib. Five rounds.',
  description: 'A daily Two Truths and a Lie trivia game.',
  applicationName: 'Fibble',
  icons: {
    icon: [
      { url: '/icons/icon.svg', type: 'image/svg+xml' },
      { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
    ],
    apple: '/icons/apple-touch-icon.png',
  },
  // Shared links show a preview card: these, the title and description above, and
  // opengraph-image.png in this folder. Its address comes from Vercel's production domain.
  openGraph: { type: 'website', siteName: 'Fibble' },
  twitter: { card: 'summary_large_image' },
  appleWebApp: { capable: true, title: 'Fibble', statusBarStyle: 'black-translucent' },
};

export const viewport: Viewport = {
  themeColor: '#0a0a0b',
  colorScheme: 'dark',
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Render every page per request: the CSP nonce from src/proxy.ts is new each time, and a page
  // built ahead of time couldn't carry it (its scripts would be blocked).
  await connection();
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable}`}>
      <body className="min-h-dvh antialiased">
        {children}
        <ServiceWorker />
      </body>
    </html>
  );
}
