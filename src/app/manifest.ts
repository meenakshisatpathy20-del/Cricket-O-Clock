import type { MetadataRoute } from 'next';
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Cricket O'Clock", short_name: "O'Clock", description: "It's always cricket o'clock.", start_url: '/', display: 'standalone', background_color: '#f3f6fa', theme_color: '#f3f6fa',
    icons: [{ src: '/icon-192.png', sizes: '192x192', type: 'image/png' }, { src: '/icon-512.png', sizes: '512x512', type: 'image/png' }, { src: '/icon-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }],
  };
}
