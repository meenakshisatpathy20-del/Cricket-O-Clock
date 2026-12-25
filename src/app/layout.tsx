import type { Metadata, Viewport } from 'next';
import '@fontsource/plus-jakarta-sans/latin-500.css';
import '@fontsource/plus-jakarta-sans/latin-700.css';
import '@fontsource/plus-jakarta-sans/latin-800.css';
import '@fontsource/kalam/latin-700.css';
import medium from '@fontsource/plus-jakarta-sans/files/plus-jakarta-sans-latin-500-normal.woff2';
import bold from '@fontsource/plus-jakarta-sans/files/plus-jakarta-sans-latin-700-normal.woff2';
import extraBold from '@fontsource/plus-jakarta-sans/files/plus-jakarta-sans-latin-800-normal.woff2';
import hand from '@fontsource/kalam/files/kalam-latin-700-normal.woff2';
import './globals.css';
import { Analytics } from '../components/Analytics.tsx';
import { site } from '../lib/site.ts';


export const metadata: Metadata = {
  metadataBase: new URL(site),
  title: { default: "Cricket O'Clock: live cricket match centre", template: "%s | Cricket O'Clock" },
  description: 'A live, ball-by-ball match centre for hearts that beat ball by ball. Predict each over, chat with fans and ask the match anything. No ads.',
  manifest: '/manifest.webmanifest',
  icons: { icon: '/icon.svg', apple: '/icon-192.png' },
  appleWebApp: { capable: true, title: "Cricket O'Clock", statusBarStyle: 'default' },
  openGraph: { title: "Cricket O'Clock: live cricket that never misses a ball", description: 'Predict each over, play the ball yourself and ask the match anything. No ads.', type: 'website', siteName: "Cricket O'Clock", images: [{ url: '/og.png', width: 1200, height: 630, alt: 'The live scoreboard and stadium in Cricket O\'Clock' }] },
  twitter: { card: 'summary_large_image' },
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: '#0b3222' };

// Daylight is the default. This runs before the first paint, so a fan who chose floodlights never sees a white flash,
// and one who is matching their TV never sees the newest score (.held hides it).
const theme = `try{if(localStorage.getItem('coc:theme')==='night')document.documentElement.classList.remove('daylight');if(Number(sessionStorage.getItem('coc:delay')))document.documentElement.classList.add('held')}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="daylight" suppressHydrationWarning>
      {/* Fetch the letters at once, so text doesn't change shape after it appears. */}
      <head>{[medium, bold, extraBold, hand].map((f) => typeof f === 'string' ? f : f.src).map((f) => <link key={f} rel="preload" as="font" type="font/woff2" crossOrigin="anonymous" href={f} />)}<script dangerouslySetInnerHTML={{ __html: theme }} /></head>
      <body>{children}<Analytics /></body>
    </html>
  );
}
