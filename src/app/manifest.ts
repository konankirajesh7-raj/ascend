import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'ASCEND',
    short_name: 'ASCEND',
    description: 'Turn goals into action.',
    start_url: '/dashboard',
    display: 'standalone',
    background_color: '#0A0A1A',
    theme_color: '#0A0A1A',
    icons: [{ src: '/favicon.ico', sizes: 'any', type: 'image/x-icon' }],
  };
}
