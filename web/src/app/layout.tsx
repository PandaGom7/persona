import type { Metadata, Viewport } from "next";
import { BottomNav } from "@/components/BottomNav";
import "./globals.css";

export const metadata: Metadata = {
  title: "PERSONA — 나의 성격으로 만드는 관계형 AI",
  description:
    "내 핵심 성격과 고유 말투를 유지하며 아빠·친구·직장 동료 역할로 대화하고 자기 이해 패턴을 확인하는 PERSONA 데모",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#FAF9F6",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ko">
      <body className="min-h-dvh bg-[#EFEDE8] text-stone-900">
        <div className="relative mx-auto flex min-h-dvh w-full max-w-md flex-col bg-[#FAF9F6] shadow-[0_0_40px_rgba(28,25,23,0.08)] border-x border-stone-200/80">
          <main className="flex-1 pb-20">{children}</main>
          <BottomNav />
        </div>
      </body>
    </html>
  );
}
