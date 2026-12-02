import type { Metadata } from "next";
import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { BotIdClient } from "botid/client";
import "./globals.css";

export const metadata: Metadata = {
  title: "Vocal Studio · 실시간 보컬 트레이닝 & 퍼펙트 스코어",
  description:
    "Web Audio API, Pitchy, HTML5 Canvas 기반 실시간 음정·박자·바이브레이션·폴링 트레이닝 및 채점 앱",
};

const protectedRoutes = [{ path: "/api/*", method: "*" }];

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ko" className="h-full antialiased">
      <head>
        <BotIdClient protect={protectedRoutes} />
      </head>
      <body className="min-h-full flex flex-col font-sans">
        {children}
        <Analytics />
        <SpeedInsights />
      </body>
    </html>
  );
}
