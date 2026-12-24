import type { Metadata, Viewport } from 'next';
import '@fontsource/plus-jakarta-sans/latin-500.css';
import '@fontsource/plus-jakarta-sans/latin-700.css';
import '@fontsource/plus-jakarta-sans/latin-800.css';
import '@fontsource/kalam/latin-700.css';
import './globals.css';
import { Analytics } from '../components/Analytics.tsx';

const site = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000';
export const metadata: Metadata = {
  metadataBase: new URL(site),
  title: { default: "Cricket O'Clock: live cricket match centre", template: "%s | Cricket O'Clock" },
  description: 'A live, ball-by-ball match centre for hearts that beat ball by ball. Predict each over, chat with fans and ask the match anything. No ads.',
  manifest: '/manifest.webmanifest',
  icons: { icon: '/icon.svg', apple: '/icon-192.png' },
  appleWebApp: { capable: true, title: "Cricket O'Clock", statusBarStyle: 'black-translucent' },
  openGraph: { title: "Cricket O'Clock", description: "It's always cricket o'clock.", type: 'website', images: ['/icon-512.png'] },
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: '#090d16' };

// Runs before the first paint, so a daylight fan never sees a dark flash.
const theme = `try{if(localStorage.getItem('coc:theme')==='day')document.documentElement.classList.add('daylight')}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: theme }} /></head>
      <body>{children}<Analytics /></body>
    </html>
  );
}
