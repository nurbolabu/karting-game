import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import './globals.css';

export const metadata: Metadata = {
  title: 'Threads Games · Картинг — гонки онлайн',
  description: 'Threads Games · Картинг: зимняя трасса, гонка онлайн до 8 игроков или заезд на время. Нажми и гоняйся!',
  openGraph: {
    title: 'Threads Games · Картинг: побей мой результат!',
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
