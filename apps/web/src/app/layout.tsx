import type { Metadata } from 'next';
import Script from 'next/script';
import './globals.css';
import { THEME_INIT_SCRIPT } from '@/lib/theme';
import { ThemeProvider } from '@/components/theme/theme-provider';

export const metadata: Metadata = {
  title: 'SkyThinks — CRM & ERP',
  description: 'SkyThinks — multi-tenant CRM and ERP platform for sales, purchasing and inventory.',
  icons: {
    icon: [{ url: '/skythinks-ai-mark-192.png', type: 'image/png', sizes: '192x192' }],
    apple: '/skythinks-ai-mark.png',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <Script id="theme-init" strategy="beforeInteractive">
          {THEME_INIT_SCRIPT}
        </Script>
      </head>
      <body className="min-h-screen antialiased">
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}
