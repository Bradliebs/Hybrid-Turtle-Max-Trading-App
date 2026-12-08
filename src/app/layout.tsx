import type { Metadata } from 'next';
import { Inter } from 'next/font/google';
import './globals.css';
import LiveDataBootstrap from '@/components/shared/LiveDataBootstrap';
import '@/lib/env';
import '@/lib/cache-init';

const inter = Inter({ subsets: ['latin'] });

export const metadata: Metadata = {
  title: 'Intelligent Investing & Trading',
  description: 'OpenRouter-powered independent investment research analyst, portfolio adviser, and risk manager for UK Trading 212 ISA',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="dark">
      <body className={`${inter.className} antialiased min-h-screen bg-background`}>
        <LiveDataBootstrap />
        {children}
      </body>
    </html>
  );
}
