import type { MetadataRoute } from 'next';

const siteUrl = 'https://aidatamarketplacefinal.vercel.app';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      allow: ['/'],
      disallow: [
        '/pipeline',
        '/deal-desk',
        '/admin',
        '/api/',
        '/buyer-deal-room',
      ],
    },
    sitemap: `${siteUrl}/sitemap.xml`,
    host: siteUrl,
  };
}
