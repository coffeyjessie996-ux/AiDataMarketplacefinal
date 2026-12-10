import './globals.css';
import type { Metadata } from 'next';
import CustomerAccessGate from './components/CustomerAccessGate';

export const metadata: Metadata = {
  title: 'AI Companion Factory',
  description: 'Create and customize your own AI companion.',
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
