import './globals.css';
import type { Metadata } from 'next';
import CustomerAccessGate from './components/CustomerAccessGate';

export const metadata: Metadata = {
  title: 'Project EVERYTHING | Global Business Intelligence',
  description: 'Discover opportunities, connect business intelligence, and build trusted data products across industries.'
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
