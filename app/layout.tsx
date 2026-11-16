import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Visualize — a feed that shows its taste',
  description:
    'Visual discovery with a feed contract: taste-matched retrieval, hard diversity floors, and reasons you can read.'
};

export const viewport: Viewport = {
  themeColor: '#f3efe7',
  width: 'device-width',
  initialScale: 1
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
