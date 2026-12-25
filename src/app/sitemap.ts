import type { MetadataRoute } from 'next';
import { site } from '../lib/site.ts';
export default function sitemap(): MetadataRoute.Sitemap {
  
  return [
    { url: `${site}/`, changeFrequency: 'always', priority: 1 },
    { url: `${site}/proof`, changeFrequency: 'weekly', priority: 0.8 },
    { url: `${site}/finals`, changeFrequency: 'weekly', priority: 0.8 },
    { url: `${site}/updates`, changeFrequency: 'weekly', priority: 0.6 },
  ];
}
