import type { Metadata } from 'next';
import { Plus_Jakarta_Sans, Noto_Sans_SC, JetBrains_Mono } from 'next/font/google';
import './globals.css';

const jakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-jakarta',
  display: 'swap',
});

const notoSc = Noto_Sans_SC({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-noto-sc',
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Nexus · 全域运营增效工作台',
  description:
    '全域社媒运营增效工作台：26+ 海内外实时热点雷达与关键词搜索、多维营销节点排期日历、选题看板、爆款拆解、全链路技能中心、多平台合规直发、账号异动监测与达人合作工作流。',
  openGraph: {
    title: 'Nexus · 全域运营增效工作台',
    description:
      '涵盖 26+ 海内外实时社媒热点搜索、多维营销日历、爆款拆解、多平台直发与达人合作全链路的一站式运营平台。',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Nexus · 全域运营增效工作台',
    description:
      '全域社媒运营增效工作台，数据真实可溯源，覆盖内容策划、分发与达人投放全链路。',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="zh-CN"
      className={`${jakarta.variable} ${notoSc.variable} ${jetbrainsMono.variable}`}
      suppressHydrationWarning
    >
      <body
        className="bg-[#F8F9FA] dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 antialiased selection:bg-blue-600/15 selection:text-blue-700 dark:selection:text-blue-300"
        suppressHydrationWarning
      >
        {children}
      </body>
    </html>
  );
}
