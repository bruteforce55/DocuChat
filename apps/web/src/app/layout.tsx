import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'DocuChat — Verifiable Document Q&A',
  description:
    'Upload PDFs and ask questions grounded exclusively in your documents with page-level citations.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="font-sans antialiased">{children}</body>
    </html>
  );
}
