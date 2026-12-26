import './globals.css';
import type { Metadata } from 'next';
import CustomerAccessGate from './components/CustomerAccessGate';

const siteUrl = 'https://aidatamarketplacefinal.vercel.app';

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: 'Project EVERYTHING | Business Document & Data Services',
    template: '%s | Project EVERYTHING',
  },
  description: 'AI-assisted business document organization, Excel data extraction, data cleanup, and quality checks. Request a scoped pilot quote.',
  applicationName: 'Project EVERYTHING',
  alternates: { canonical: '/' },
  openGraph: {
    type: 'website',
    url: siteUrl,
    siteName: 'Project EVERYTHING',
    title: 'Project EVERYTHING | Business Document & Data Services',
    description: 'Organize business documents, extract agreed fields into Excel, and flag missing or inconsistent data.',
  },
  twitter: {
    card: 'summary',
    title: 'Project EVERYTHING | Business Document & Data Services',
    description: 'Business document organization, Excel extraction, and data quality checks.',
  },
  robots: {
    index: true,
    follow: true,
    googleBot: { index: true, follow: true, 'max-image-preview': 'large' },
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <CustomerAccessGate>{children}</CustomerAccessGate>
      </body>
    </html>
  );
}
