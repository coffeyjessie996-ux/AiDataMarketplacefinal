import type { MetadataRoute } from 'next';

const siteUrl = 'https://aidatamarketplacefinal.vercel.app';

export default function sitemap(): MetadataRoute.Sitemap {
  const pages = [
    { path: '/', priority: 1, changeFrequency: 'weekly' as const },
    { path: '/for-businesses', priority: 0.95, changeFrequency: 'weekly' as const },
    { path: '/marketplace', priority: 0.65, changeFrequency: 'weekly' as const },
    { path: '/companion-factory', priority: 0.45, changeFrequency: 'monthly' as const },
  ];

  return pages.map(page => ({
    url: `${siteUrl}${page.path}`,
    lastModified: new Date(),
    changeFrequency: page.changeFrequency,
    priority: page.priority,
  }));
}
