"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  BarChart3,
  Brain,
  ChevronRight,
  MessageCircle,
  Sparkles,
  UserPlus,
} from "lucide-react";
import {
  ensureActiveSession,
  getLatestPersonality,
  listPersonas,
  listUsers,
  saveStoredSession,
} from "@/lib/api";
import type { PersonaItem, PersonalityProfile, UserSession } from "@/lib/types";
import { getRoleMeta, RoleBadge } from "@/components/RoleBadge";

export default function HomePage() {
  const [session, setSession] = useState<UserSession | null>(null);
  const [users, setUsers] = useState<UserSession[]>([]);
  const [profile, setProfile] = useState<PersonalityProfile | null>(null);
  const [personas, setPersonas] = useState<PersonaItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [active, allUsers] = await Promise.all([ensureActiveSession(), listUsers()]);
      setSession(active);
      setUsers(allUsers);

      if (active) {
        const [pList, latestProfile] = await Promise.all([
          listPersonas(active.user_id),
          getLatestPersonality(active.user_id).catch(() => null),
        ]);
        setPersonas(pList);
        setProfile(latestProfile);
      } else {
        setPersonas([]);
        setProfile(null);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "백엔드 서버(localhost:8000)에 연결할 수 없습니다."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSwitchUser = async (target: UserSession) => {
    saveStoredSession(target);
    await loadData();
  };

  return (
    <div className="space-y-5 px-4 pt-5 pb-6">
      {/* Top Header */}
      <header className="flex items-center justify-between">
        <div>
          <p className="text-[11px] font-semibold tracking-[0.14em] text-indigo-600 uppercase">
            PERSONA · 2-DAY DEMO
          </p>
          <h1 className="mt-0.5 text-xl font-bold tracking-tight text-stone-900">
            {session ? `${session.nickname}님의 관계형 AI` : "나의 성격으로 만드는 AI"}
          </h1>
        </div>
        <Link
          href="/onboarding"
          className="inline-flex items-center gap-1 rounded-full bg-stone-900 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-stone-800"
        >
          <UserPlus className="h-3.5 w-3.5" />
          <span>새 성격 분석</span>
        </Link>
      </header>

      {/* Quick User Switcher if multiple sessions exist */}
      {users.length > 0 && (
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          <span className="shrink-0 text-[11px] font-medium text-stone-500">세션:</span>
          {users.map((u) => {
            const active = session?.user_id === u.user_id;
            return (
              <button
                key={u.user_id}
                type="button"
                onClick={() => handleSwitchUser(u)}
                className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-medium transition ${
                  active
                    ? "bg-indigo-600 text-white shadow-sm"
                    : "border border-stone-200 bg-white text-stone-600 hover:bg-stone-50"
                }`}
              >
                {u.nickname}
                {u.nickname === "민수" ? " (데모)" : ""}
              </button>
            );
          })}
        </div>
      )}

      {error && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-800">
          <p className="font-semibold">백엔드 연결 확인 필요</p>
          <p className="mt-1 leading-relaxed">{error}</p>
        </div>
      )}

      {loading ? (
        <div className="space-y-3">
          <div className="h-32 animate-pulse rounded-3xl bg-stone-200/70" />
          <div className="h-24 animate-pulse rounded-2xl bg-stone-200/70" />
          <div className="h-24 animate-pulse rounded-2xl bg-stone-200/70" />
        </div>
      ) : (
        <>
          {/* Core Personality Summary Card (1-A) */}
          <section className="rounded-3xl bg-gradient-to-br from-indigo-600 via-indigo-600 to-violet-600 p-5 text-white shadow-md">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-medium backdrop-blur-sm">
                <Sparkles className="h-3 w-3" />
                1-A Core Personality 유지
              </span>
              <span className="rounded-full bg-white/15 px-2 py-0.5 font-mono text-[10px]">
                비진단
              </span>
            </div>

            {profile ? (
              <div className="mt-3 space-y-2.5">
                <h2 className="text-base font-bold leading-snug">
                  {profile.archetype_summary}
                </h2>
                {profile.traits_json?.core_speech_style && (
                  <p className="rounded-2xl bg-white/10 p-2.5 text-xs leading-relaxed text-indigo-50">
                    <span className="font-semibold text-white">고유 말투: </span>
                    {profile.traits_json.core_speech_style}
                  </p>
                )}
                <div className="flex items-center justify-between pt-1 text-xs">
                  <span className="text-indigo-100">
                    8개 영역 요약 완료 · 역할별 호칭/도메인만 구분
                  </span>
                  <Link
                    href="/my"
                    className="inline-flex items-center gap-0.5 font-semibold text-white underline-offset-2 hover:underline"
                  >
                    상세보기
                    <ChevronRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </div>
            ) : (
              <div className="mt-3 space-y-3">
                <h2 className="text-base font-bold">
                  6개 질문으로 나의 핵심 성격을 먼저 분석해 보세요
                </h2>
                <p className="text-xs leading-relaxed text-indigo-100">
                  나의 말투와 사고방식을 그대로 담은 아빠·친구·직장 동료 AI를 만들고
                  갈등·행동 패턴까지 한눈에 볼 수 있습니다.
                </p>
                <Link
                  href="/onboarding"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3.5 py-2 text-xs font-bold text-indigo-700 shadow-sm transition hover:bg-indigo-50"
                >
                  <span>성격 분석 시작하기</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            )}
          </section>

          {/* Persona Cards & Recent Conversations */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-sm font-bold text-stone-900">나의 페르소나 · 최근 대화</h2>
                <p className="text-[11px] text-stone-500">
                  같은 고민을 다른 역할에게 털어놓고 1-A 일관성을 비교해 보세요
                </p>
              </div>
              <Link
                href="/personas"
                className="text-xs font-semibold text-indigo-600 hover:text-indigo-700"
              >
                + 관리/추가
              </Link>
            </div>

            {personas.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-stone-300 bg-white p-6 text-center">
                <p className="text-sm font-semibold text-stone-800">
                  아직 생성된 페르소나가 없어요
                </p>
                <p className="mt-1 text-xs text-stone-500">
                  성격 분석 후 아빠·친구·직장 동료 역할을 만들어 대화를 시작해 보세요.
                </p>
                <Link
                  href={profile ? "/personas" : "/onboarding"}
                  className="mt-3 inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
                >
                  {profile ? "페르소나 만들기" : "온보딩 시작하기"}
                  <ArrowRight className="h-3.5 w-3.5" />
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
                      className="block rounded-2xl border border-stone-200/90 bg-white p-3.5 shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition hover:border-indigo-300 hover:shadow-sm"
                    >
                      <div className="flex items-start gap-3">
                        <div
                          className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-lg ${meta.avatarClass}`}
                        >
                          {meta.emoji}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 truncate">
                              <span className="truncate text-sm font-bold text-stone-900">
                                {persona.name}
                              </span>
                              <RoleBadge type={persona.relationship_type} />
                            </div>
                            <span className="shrink-0 text-[11px] text-stone-400">
                              대화 {persona.message_count}
                            </span>
                          </div>
                          <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-stone-600">
                            {persona.latest_message ||
                              persona.role_scope_json?.tagline ||
                              "아직 대화가 없습니다. 첫 인사를 건네보세요."}
                          </p>
                          <div className="mt-2 flex items-center justify-between text-[11px] text-stone-400">
                            <span>격리 기억 {persona.memory_count}건 적용 중</span>
                            <span className="inline-flex items-center gap-0.5 font-medium text-indigo-600">
                              <MessageCircle className="h-3 w-3" />
                              대화 이어가기
                            </span>
                          </div>
                        </div>
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </section>

          {/* Quick Action Shortcuts */}
          <section className="grid grid-cols-2 gap-2.5">
            <Link
              href="/insights"
              className="rounded-2xl border border-stone-200 bg-white p-3.5 transition hover:border-indigo-300"
            >
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-violet-100 text-violet-700">
                <BarChart3 className="h-4 w-4" />
              </div>
              <p className="mt-2.5 text-xs font-bold text-stone-900">4-D 갈등·행동 리포트</p>
              <p className="mt-0.5 text-[11px] leading-snug text-stone-500">
                누적 대화로 반복 트리거와 경향성 즉시 확인
              </p>
            </Link>

            <Link
              href="/my"
              className="rounded-2xl border border-stone-200 bg-white p-3.5 transition hover:border-indigo-300"
            >
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
                <Brain className="h-4 w-4" />
              </div>
              <p className="mt-2.5 text-xs font-bold text-stone-900">격리 기억 관리</p>
              <p className="mt-0.5 text-[11px] leading-snug text-stone-500">
                캐릭터별 기억 분리 확인 및 즉시 삭제
              </p>
            </Link>
          </section>
        </>
      )}
    </div>
  );
}
