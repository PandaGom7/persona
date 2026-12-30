"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AudioLines,
  Brain,
  Loader2,
  Lock,
  Mic,
  Sparkles,
  Trash2,
  UserRound,
  Volume2,
} from "lucide-react";
import {
  deleteMemory,
  deletePersonaVoice,
  ensureActiveSession,
  getLatestPersonality,
  listMemories,
  listPersonas,
  listUsers,
  saveStoredSession,
} from "@/lib/api";
import type {
  MemoryItem,
  PersonaItem,
  PersonalityProfile,
  UserSession,
} from "@/lib/types";
import { NonDiagnosticBanner } from "@/components/NonDiagnosticBanner";
import { RoleBadge } from "@/components/RoleBadge";

export default function MyPage() {
  const [session, setSession] = useState<UserSession | null>(null);
  const [users, setUsers] = useState<UserSession[]>([]);
  const [profile, setProfile] = useState<PersonalityProfile | null>(null);
  const [personas, setPersonas] = useState<PersonaItem[]>([]);
  const [memories, setMemories] = useState<MemoryItem[]>([]);

  // "ALL" or persona_id number
  const [scopeFilter, setScopeFilter] = useState<"ALL" | number>("ALL");
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [deletingVoicePersonaId, setDeletingVoicePersonaId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async (filter: "ALL" | number) => {
    setLoading(true);
    setError(null);
    try {
      const [active, allUsers] = await Promise.all([ensureActiveSession(), listUsers()]);
      setSession(active);
      setUsers(allUsers);

      if (active) {
        const [pList, prof, memList] = await Promise.all([
          listPersonas(active.user_id),
          getLatestPersonality(active.user_id).catch(() => null),
          listMemories(active.user_id, filter === "ALL" ? undefined : filter),
        ]);
        setPersonas(pList);
        setProfile(prof);
        setMemories(memList);
      } else {
        setPersonas([]);
        setProfile(null);
        setMemories([]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "마이 데이터를 불러오지 못했습니다.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData(scopeFilter);
  }, [loadData, scopeFilter]);

  const handleDeleteMemory = async (memoryId: number) => {
    if (!session) return;
    setDeletingId(memoryId);
    setError(null);
    try {
      await deleteMemory(memoryId, session.user_id);
      setMemories((prev) => prev.filter((m) => m.memory_id !== memoryId));
    } catch (err) {
      setError(err instanceof Error ? err.message : "기억 삭제에 실패했습니다.");
    } finally {
      setDeletingId(null);
    }
  };

  const handleDeleteVoice = async (personaId: number) => {
    if (!session) return;
    setDeletingVoicePersonaId(personaId);
    setError(null);
    try {
      await deletePersonaVoice(personaId, session.user_id);
      await loadData(scopeFilter);
    } catch (err) {
      setError(err instanceof Error ? err.message : "복제 음성 삭제에 실패했습니다.");
    } finally {
      setDeletingVoicePersonaId(null);
    }
  };

  const handleSwitchUser = async (u: UserSession) => {
    saveStoredSession(u);
    setScopeFilter("ALL");
    await loadData("ALL");
  };

  return (
    <div className="space-y-5 px-4 pt-5 pb-8">
      <header className="flex items-center justify-between">
        <div>
          <span className="inline-flex items-center gap-1 rounded-full bg-stone-200/70 px-2.5 py-0.5 text-[11px] font-semibold text-stone-700">
            <UserRound className="h-3 w-3" />
            마이 · 기억 통제권
          </span>
          <h1 className="mt-1 text-xl font-bold text-stone-900">
            {session ? `${session.nickname}님의 프로필 & 기억` : "마이 페이지"}
          </h1>
        </div>
        <Link
          href="/onboarding"
          className="rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-50"
        >
          재분석
        </Link>
      </header>

      {error && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-800">
          {error}
        </div>
      )}

      {/* Session Switcher */}
      {users.length > 0 && (
        <section className="rounded-2xl border border-stone-200 bg-white p-3.5 space-y-2">
          <p className="text-xs font-bold text-stone-800">닉네임 세션 전환</p>
          <div className="flex flex-wrap gap-1.5">
            {users.map((u) => {
              const active = session?.user_id === u.user_id;
              return (
                <button
                  key={u.user_id}
                  type="button"
                  onClick={() => handleSwitchUser(u)}
                  className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                    active
                      ? "bg-indigo-600 text-white"
                      : "border border-stone-200 bg-stone-50 text-stone-600 hover:bg-stone-100"
                  }`}
                >
                  {u.nickname}
                  {u.nickname === "민수" ? " (데모)" : ""}
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Core Personality Summary */}
      {profile && (
        <section className="rounded-3xl border border-stone-200 bg-white p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1 text-xs font-bold text-indigo-700">
              <Sparkles className="h-3.5 w-3.5" />
              저장된 핵심 성격 프로필 (1-A)
            </span>
          </div>
          <p className="text-sm font-bold text-stone-900">{profile.archetype_summary}</p>
          {profile.traits_json?.core_speech_style && (
            <p className="rounded-xl bg-stone-50 p-2.5 text-xs leading-relaxed text-stone-600">
              <span className="font-semibold text-stone-800">고유 말투: </span>
              {profile.traits_json.core_speech_style}
            </p>
          )}
          <NonDiagnosticBanner compact disclaimer={profile.disclaimer} />
        </section>
      )}

      {/* Per-User Isolated Voice Profiles Management */}
      {personas.length > 0 && (
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="flex items-center gap-1.5 text-sm font-bold text-stone-900">
                <AudioLines className="h-4 w-4 text-indigo-600" />
                계정별 격리 음성 프로필 ({personas.filter((p) => p.voice_mode === "REPLICATED").length}건 복제됨)
              </h2>
              <p className="mt-0.5 text-[11px] text-stone-500">
                등록된 가족·지인 복제 음성은 내 계정에만 격리 보관되며 언제든 즉시 파기할 수 있습니다.
              </p>
            </div>
            <Link
              href="/personas"
              className="shrink-0 text-xs font-semibold text-indigo-600 hover:text-indigo-700"
            >
              등록/변경
            </Link>
          </div>

          <ul className="space-y-2">
            {personas.map((p) => {
              const isReplicated = p.voice_mode === "REPLICATED";
              return (
                <li
                  key={p.persona_id}
                  className="rounded-2xl border border-stone-200 bg-white p-3.5 shadow-sm"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-bold text-stone-900">{p.name}</span>
                        <RoleBadge type={p.relationship_type} />
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            isReplicated
                              ? "bg-indigo-100 text-indigo-800"
                              : "bg-stone-100 text-stone-600"
                          }`}
                        >
                          {isReplicated ? (
                            <Mic className="h-2.5 w-2.5" />
                          ) : (
                            <Volume2 className="h-2.5 w-2.5" />
                          )}
                          {isReplicated ? "본인 동의 복제 음성" : "기본 음색"}
                        </span>
                      </div>
                      <p className="text-xs text-stone-700">{p.voice_display_name}</p>
                      <p className="truncate font-mono text-[10px] text-stone-400">
                        voice_id: {p.voice_id}
                        {isReplicated && p.voice_consent_at
                          ? ` · 동의 완료(${new Date(p.voice_consent_at).toLocaleDateString("ko-KR")})`
                          : ""}
                      </p>
                    </div>

                    {isReplicated && (
                      <button
                        type="button"
                        disabled={deletingVoicePersonaId === p.persona_id}
                        onClick={() => handleDeleteVoice(p.persona_id)}
                        className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-semibold text-rose-700 transition hover:bg-rose-100 disabled:opacity-50"
                      >
                        {deletingVoicePersonaId === p.persona_id ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Trash2 className="h-3 w-3" />
                        )}
                        즉시 삭제
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {/* Memory List & Deletion with Isolation Filter */}
      <section className="space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-1.5 text-sm font-bold text-stone-900">
              <Brain className="h-4 w-4 text-indigo-600" />
              저장된 기억 목록 ({memories.length})
            </h2>
            <p className="mt-0.5 text-[11px] text-stone-500">
              각 페르소나는 본인 기억과 USER 공통 기억만 조회합니다(격리 불변식).
            </p>
          </div>
        </div>

        {/* Filter Chips to visually verify memory isolation */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setScopeFilter("ALL")}
            className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium transition ${
              scopeFilter === "ALL"
                ? "bg-stone-900 text-white"
                : "border border-stone-200 bg-white text-stone-600"
            }`}
          >
            전체 보기
          </button>
          {personas.map((p) => (
            <button
              key={p.persona_id}
              type="button"
              onClick={() => setScopeFilter(p.persona_id)}
              className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium transition ${
                scopeFilter === p.persona_id
                  ? "bg-indigo-600 text-white"
                  : "border border-stone-200 bg-white text-stone-600"
              }`}
            >
              {p.name} 격리 뷰
            </button>
          ))}
        </div>

        {scopeFilter !== "ALL" && (
          <div className="flex items-center gap-1.5 rounded-xl bg-indigo-50 px-3 py-2 text-[11px] text-indigo-900">
            <Lock className="h-3.5 w-3.5 shrink-0 text-indigo-600" />
            <span>
              선택한 페르소나가 실제로 접근 가능한 기억(본인 기억 + USER 공통)만 표시 중입니다.
            </span>
          </div>
        )}

        {loading ? (
          <div className="flex justify-center py-8 text-stone-400">
            <Loader2 className="h-5 w-5 animate-spin" />
          </div>
        ) : memories.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-stone-300 bg-white p-6 text-center text-xs text-stone-500">
            저장된 기억이 없습니다. 페르소나와 대화를 나누면 핵심 기억이 자동으로 1줄씩 저장됩니다.
          </div>
        ) : (
          <ul className="space-y-2.5">
            {memories.map((mem) => (
              <li
                key={mem.memory_id}
                className="rounded-2xl border border-stone-200 bg-white p-3.5 shadow-sm"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold ${
                          mem.memory_scope === "USER"
                            ? "bg-violet-100 text-violet-800"
                            : mem.memory_scope === "EVENT"
                            ? "bg-sky-100 text-sky-800"
                            : "bg-stone-100 text-stone-700"
                        }`}
                      >
                        {mem.memory_scope}
                      </span>
                      {mem.relationship_type ? (
                        <RoleBadge type={mem.relationship_type} />
                      ) : (
                        <span className="rounded-full bg-violet-50 px-2 py-0.5 text-[10px] font-medium text-violet-700">
                          모든 페르소나 공통
                        </span>
                      )}
                      {mem.persona_name && (
                        <span className="text-[11px] font-medium text-stone-500">
                          {mem.persona_name}
                        </span>
                      )}
                    </div>
                    <p className="text-xs leading-relaxed text-stone-800">{mem.content}</p>
                  </div>

                  <button
                    type="button"
                    disabled={deletingId === mem.memory_id}
                    onClick={() => handleDeleteMemory(mem.memory_id)}
                    aria-label="기억 삭제"
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-stone-400 transition hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50"
                  >
                    {deletingId === mem.memory_id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
