import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import './globals.css';

export const metadata: Metadata = {
  title: 'Зимний картодром — гонки онлайн',
  description: 'Топ-даун картинг: зимняя трасса, до 8 гонщиков онлайн, боты добирают сетку. Нажми и гоняйся!',
  openGraph: {
    title: 'Зимний картодром: побей мой результат!',
    description: 'Нажми на ссылку и сразу гоняйся онлайн или на время.',
    type: 'website',
  },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ru">
      <body>{children}</body>
    </html>
  );
}
