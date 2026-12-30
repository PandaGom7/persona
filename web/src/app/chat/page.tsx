"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2, MessageCircle, Plus } from "lucide-react";
import { ensureActiveSession, listPersonas } from "@/lib/api";
import type { PersonaItem } from "@/lib/types";
import { getRoleMeta, RoleBadge } from "@/components/RoleBadge";

export default function ChatIndexPage() {
  const router = useRouter();
  const [personas, setPersonas] = useState<PersonaItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    ensureActiveSession()
      .then(async (active) => {
        if (!active) return;
        const list = await listPersonas(active.user_id);
        setPersonas(list);
        if (list.length === 1) {
          router.replace(`/chat/${list[0].persona_id}`);
        }
      })
      .finally(() => setLoading(false));
  }, [router]);

  if (loading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center text-stone-500">
        <Loader2 className="h-5 w-5 animate-spin" />
      </div>
    );
  }

  return (
    <div className="space-y-4 px-4 pt-5 pb-8">
      <header>
        <h1 className="text-xl font-bold text-stone-900">대화할 페르소나 선택</h1>
        <p className="mt-1 text-xs text-stone-500">
          역할마다 격리된 기억과 7계층 프롬프트로 대화가 진행됩니다.
        </p>
      </header>

      {personas.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-stone-300 bg-white p-6 text-center space-y-3">
          <p className="text-sm font-semibold text-stone-800">대화할 페르소나가 없습니다</p>
          <p className="text-xs text-stone-500">
            먼저 페르소나 탭에서 아빠·친구·직장 동료 캐릭터를 생성해 주세요.
          </p>
          <Link
            href="/personas"
            className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white"
          >
            <Plus className="h-3.5 w-3.5" />
            페르소나 만들기
          </Link>
        </div>
      ) : (
        <div className="space-y-2.5">
          {personas.map((persona) => {
            const meta = getRoleMeta(persona.relationship_type);
            return (
              <Link
                key={persona.persona_id}
                href={`/chat/${persona.persona_id}`}
                className="flex items-center gap-3 rounded-2xl border border-stone-200 bg-white p-3.5 transition hover:border-indigo-300"
              >
                <div
                  className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-lg ${meta.avatarClass}`}
                >
                  {meta.emoji}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-sm font-bold text-stone-900">
                      {persona.name}
                    </span>
                    <RoleBadge type={persona.relationship_type} />
                  </div>
                  <p className="mt-1 truncate text-xs text-stone-500">
                    {persona.latest_message || "대화를 시작해 보세요."}
                  </p>
                </div>
                <MessageCircle className="h-4 w-4 shrink-0 text-indigo-500" />
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
