"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BarChart3, Home, MessageCircle, Sparkles, UserRound } from "lucide-react";

const TABS = [
  { href: "/", label: "홈", icon: Home, match: (p: string) => p === "/" },
  {
    href: "/personas",
    label: "페르소나",
    icon: Sparkles,
    match: (p: string) => p.startsWith("/personas") || p.startsWith("/onboarding"),
  },
  {
    href: "/chat",
    label: "채팅",
    icon: MessageCircle,
    match: (p: string) => p.startsWith("/chat"),
  },
  {
    href: "/insights",
    label: "인사이트",
    icon: BarChart3,
    match: (p: string) => p.startsWith("/insights"),
  },
  {
    href: "/my",
    label: "마이",
    icon: UserRound,
    match: (p: string) => p.startsWith("/my"),
  },
];

export function BottomNav() {
  const pathname = usePathname() || "/";

  return (
    <nav
      aria-label="하단 메뉴"
      className="fixed bottom-0 left-1/2 z-40 w-full max-w-md -translate-x-1/2 border-t border-stone-200/90 bg-white/95 backdrop-blur-md"
    >
      <ul className="grid grid-cols-5 px-1 py-1.5">
        {TABS.map((tab) => {
          const active = tab.match(pathname);
          const Icon = tab.icon;
          return (
            <li key={tab.href}>
              <Link
                href={tab.href}
                className={`flex flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 transition-colors ${
                  active
                    ? "text-indigo-600"
                    : "text-stone-400 hover:text-stone-700"
                }`}
              >
                <Icon className="h-5 w-5" strokeWidth={active ? 2.3 : 1.8} />
                <span className={`text-[10px] ${active ? "font-semibold" : "font-medium"}`}>
                  {tab.label}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
