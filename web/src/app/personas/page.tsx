"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AudioLines,
  BellRing,
  Loader2,
  MessageCircle,
  Mic,
  Moon,
  Plus,
  ShieldCheck,
  Sun,
  Trash2,
  Volume2,
} from "lucide-react";
import {
  createPersona,
  deletePersonaVoice,
  ensureActiveSession,
  getLatestPersonality,
  getMetaTemplates,
  listPersonas,
  triggerProactiveMessage,
} from "@/lib/api";
import type {
  PersonaItem,
  PersonalityProfile,
  ProactiveSlot,
  ProactiveTriggerResponse,
  RelationshipType,
  RoleTemplateMeta,
  UserSession,
  VoiceReplicateResponse,
} from "@/lib/types";
import { getRoleMeta, RoleBadge } from "@/components/RoleBadge";
import { VoiceStudioCard } from "@/components/VoiceStudioCard";

const ROLE_ORDER: RelationshipType[] = ["FAMILY_FATHER", "FRIEND", "COWORKER"];

export default function PersonasPage() {
  const [session, setSession] = useState<UserSession | null>(null);
  const [profile, setProfile] = useState<PersonalityProfile | null>(null);
  const [templates, setTemplates] = useState<Record<RelationshipType, RoleTemplateMeta> | null>(
    null
  );
  const [personas, setPersonas] = useState<PersonaItem[]>([]);

  const [selectedRole, setSelectedRole] = useState<RelationshipType>("FAMILY_FATHER");
  const [customName, setCustomName] = useState("");
  const [creating, setCreating] = useState(false);

  const [triggeringKey, setTriggeringKey] = useState<string | null>(null);
  const [proactivePreview, setProactivePreview] = useState<ProactiveTriggerResponse | null>(null);

  const [consentScript, setConsentScript] = useState(
    "본인은 PERSONA 서비스에서 나의 목소리를 AI 음성으로 복제·생성하여 가족 및 지인과의 개인 대화에 사용하는 것에 명시적으로 동의합니다."
  );
  const [openVoicePersonaId, setOpenVoicePersonaId] = useState<number | null>(null);
  const [voiceBanner, setVoiceBanner] = useState<string | null>(null);
  const [deletingVoiceId, setDeletingVoiceId] = useState<number | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [active, meta] = await Promise.all([ensureActiveSession(), getMetaTemplates()]);
      setSession(active);
      setTemplates(meta.role_templates);
      if (meta.voice_consent_script) {
        setConsentScript(meta.voice_consent_script);
      }

      if (active) {
        const [pList, latestProf] = await Promise.all([
          listPersonas(active.user_id),
          getLatestPersonality(active.user_id).catch(() => null),
        ]);
        setPersonas(pList);
        setProfile(latestProf);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "데이터를 불러오지 못했습니다.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleCreatePersona = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session) return;
    setError(null);
    setCreating(true);
    try {
      await createPersona(session.user_id, selectedRole, customName);
      setCustomName("");
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "페르소나 생성에 실패했습니다.");
    } finally {
      setCreating(false);
    }
  };

  const handleProactiveTrigger = async (personaId: number, slot: ProactiveSlot) => {
    if (!session) return;
    const key = `${personaId}-${slot}`;
    setTriggeringKey(key);
    setError(null);
    try {
      const res = await triggerProactiveMessage(session.user_id, personaId, slot);
      setProactivePreview(res);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "선제 인사 생성에 실패했습니다.");
    } finally {
      setTriggeringKey(null);
    }
  };

  const handleVoiceRegistered = async (res: VoiceReplicateResponse) => {
    setOpenVoicePersonaId(null);
    setVoiceBanner(
      `'${res.voice_display_name}' 맞춤 음성이 내 계정에 격리 저장되었습니다 (${res.voice_id} · mode: ${res.tts_mode}).`
    );
    await loadAll();
  };

  const handleDeleteVoice = async (personaId: number) => {
    if (!session) return;
    setDeletingVoiceId(personaId);
    setError(null);
    setVoiceBanner(null);
    try {
      await deletePersonaVoice(personaId, session.user_id);
      setVoiceBanner("복제 음성을 즉시 삭제하고 기본 역할 음색으로 복원했습니다.");
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "복제 음성 삭제에 실패했습니다.");
    } finally {
      setDeletingVoiceId(null);
    }
  };

  return (
    <div className="space-y-5 px-4 pt-5 pb-8">
      <header className="space-y-1">
        <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700">
          1-A 성격 유지 · 2-A ROLE_ONLY · 3-B 선제 인사
        </span>
        <h1 className="text-xl font-bold text-stone-900">페르소나 관리 & 선제 인사 테스트</h1>
        <p className="text-xs leading-relaxed text-stone-500">
          {session
            ? `${session.nickname}님의 핵심 성격은 유지하고, 관계 역할 템플릿(아빠·친구·직장 동료)만 선택해 캐릭터를 생성합니다.`
            : "먼저 성격 분석을 완료해 주세요."}
        </p>
      </header>

      {error && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-800">
          {error}
        </div>
      )}

      {voiceBanner && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs leading-relaxed text-emerald-900">
          <div className="flex items-center gap-1.5 font-bold">
            <AudioLines className="h-4 w-4 text-emerald-700" />
            <span>계정별 맞춤 음성 업데이트</span>
          </div>
          <p className="mt-1">{voiceBanner}</p>
        </div>
      )}

      {/* 3-B Proactive Trigger Result Toast Card */}
      {proactivePreview && (
        <section className="rounded-3xl border border-indigo-200 bg-indigo-50/90 p-4 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-indigo-900">
              <BellRing className="h-4 w-4 text-indigo-600" />
              <span>
                3-B {proactivePreview.time_slot === "MORNING" ? "아침" : "저녁"} 선제 인사 도착
              </span>
            </div>
            <RoleBadge type={proactivePreview.relationship_type} />
          </div>

          <p className="mt-2.5 rounded-2xl bg-white p-3 text-xs leading-relaxed text-stone-800 shadow-sm">
            “{proactivePreview.message.content}”
          </p>

          <div className="mt-2.5 space-y-1">
            <p className="text-[11px] font-semibold text-indigo-800">
              참조된 격리 기억 ({proactivePreview.referenced_memories.length}건)
            </p>
            {proactivePreview.referenced_memories.length > 0 ? (
              <ul className="space-y-1 text-[11px] text-indigo-900/80">
                {proactivePreview.referenced_memories.map((m, i) => (
                  <li key={i} className="truncate">
                    • {m}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-[11px] text-indigo-900/70">
                • 아직 저장된 기억이 없어 기본 안부 템플릿으로 생성되었습니다.
              </p>
            )}
          </div>

          <div className="mt-3 flex justify-end">
            <Link
              href={`/chat/${proactivePreview.persona_id}`}
              className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              <MessageCircle className="h-3.5 w-3.5" />
              채팅방에서 이어서 답장하기
            </Link>
          </div>
        </section>
      )}

      {/* Create Persona Card (2-A ROLE_ONLY) */}
      <section className="rounded-3xl border border-stone-200 bg-white p-4 shadow-sm space-y-3.5">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-stone-900">새 페르소나 생성</h2>
            <p className="mt-0.5 text-[11px] text-stone-500">
              실제 가족·지인 정보 입력 없이 역할 템플릿만 적용합니다.
            </p>
          </div>
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
            <ShieldCheck className="h-3 w-3" />
            2-A ROLE_ONLY
          </span>
        </div>

        {!profile && !loading ? (
          <div className="rounded-2xl bg-stone-50 p-4 text-center">
            <p className="text-xs font-semibold text-stone-700">
              먼저 나의 핵심 성격 프로필이 필요합니다
            </p>
            <Link
              href="/onboarding"
              className="mt-2.5 inline-flex items-center rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white"
            >
              성격 분석하러 가기
            </Link>
          </div>
        ) : (
          <form onSubmit={handleCreatePersona} className="space-y-3">
            <div className="grid grid-cols-3 gap-2">
              {ROLE_ORDER.map((roleKey) => {
                const meta = getRoleMeta(roleKey);
                const tpl = templates?.[roleKey];
                const active = selectedRole === roleKey;
                const handleVoiceRegistered = async (res: VoiceReplicateResponse) => {
    setOpenVoicePersonaId(null);
    setVoiceBanner(
      `'${res.voice_display_name}' 맞춤 음성이 내 계정에 격리 저장되었습니다 (${res.voice_id} · mode: ${res.tts_mode}).`
    );
    await loadAll();
  };

  const handleDeleteVoice = async (personaId: number) => {
    if (!session) return;
    setDeletingVoiceId(personaId);
    setError(null);
    setVoiceBanner(null);
    try {
      await deletePersonaVoice(personaId, session.user_id);
      setVoiceBanner("복제 음성을 즉시 삭제하고 기본 역할 음색으로 복원했습니다.");
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "복제 음성 삭제에 실패했습니다.");
    } finally {
      setDeletingVoiceId(null);
    }
  };

  return (
                  <button
                    key={roleKey}
                    type="button"
                    onClick={() => setSelectedRole(roleKey)}
                    className={`rounded-2xl border p-2.5 text-left transition ${
                      active
                        ? "border-indigo-500 bg-indigo-50/70 ring-1 ring-indigo-500"
                        : "border-stone-200 bg-stone-50/60 hover:bg-stone-50"
                    }`}
                  >
                    <div className="text-lg">{meta.emoji}</div>
                    <p className="mt-1 text-xs font-bold text-stone-900">
                      {tpl?.label || meta.label}
                    </p>
                    <p className="mt-0.5 line-clamp-2 text-[10px] leading-tight text-stone-500">
                      {tpl?.conversation_domain || "역할 전용 대화"}
                    </p>
                  </button>
                );
              })}
            </div>

            {templates?.[selectedRole] && (
              <div className="rounded-xl bg-stone-50 px-3 py-2 text-[11px] leading-relaxed text-stone-600">
                <p>
                  <span className="font-semibold text-stone-800">대화 도메인: </span>
                  {templates[selectedRole].conversation_domain}
                </p>
              </div>
            )}

            <div className="flex gap-2">
              <input
                type="text"
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
                placeholder={
                  templates?.[selectedRole]?.default_name || "캐릭터 이름 (비우면 기본 이름)"
                }
                className="flex-1 rounded-xl border border-stone-200 bg-stone-50 px-3 py-2 text-xs text-stone-900 outline-none focus:border-indigo-500 focus:bg-white"
              />
              <button
                type="submit"
                disabled={creating || !session}
                className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-stone-900 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-stone-800 disabled:opacity-50"
              >
                {creating ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Plus className="h-3.5 w-3.5" />
                )}
                생성
              </button>
            </div>
          </form>
        )}
      </section>

      {/* Existing Personas + 3-B Proactive Test Buttons */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-stone-900">
            생성된 페르소나 ({personas.length})
          </h2>
          <span className="text-[11px] text-stone-500">3-B 선제 인사 버튼 시연</span>
        </div>

        {loading ? (
          <div className="space-y-2.5">
            <div className="h-28 animate-pulse rounded-2xl bg-stone-200/70" />
            <div className="h-28 animate-pulse rounded-2xl bg-stone-200/70" />
          </div>
        ) : personas.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-stone-300 bg-white p-6 text-center text-xs text-stone-500">
            위에서 아빠·친구·직장 동료 중 원하는 역할을 선택해 첫 페르소나를 만들어 보세요.
          </div>
        ) : (
          <div className="space-y-3">
            {personas.map((persona) => {
              const meta = getRoleMeta(persona.relationship_type);
              const morningLoading = triggeringKey === `${persona.persona_id}-MORNING`;
              const eveningLoading = triggeringKey === `${persona.persona_id}-EVENING`;

              const handleVoiceRegistered = async (res: VoiceReplicateResponse) => {
    setOpenVoicePersonaId(null);
    setVoiceBanner(
      `'${res.voice_display_name}' 맞춤 음성이 내 계정에 격리 저장되었습니다 (${res.voice_id} · mode: ${res.tts_mode}).`
    );
    await loadAll();
  };

  const handleDeleteVoice = async (personaId: number) => {
    if (!session) return;
    setDeletingVoiceId(personaId);
    setError(null);
    setVoiceBanner(null);
    try {
      await deletePersonaVoice(personaId, session.user_id);
      setVoiceBanner("복제 음성을 즉시 삭제하고 기본 역할 음색으로 복원했습니다.");
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "복제 음성 삭제에 실패했습니다.");
    } finally {
      setDeletingVoiceId(null);
    }
  };

  return (
                <div
                  key={persona.persona_id}
                  className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <div
                        className={`flex h-10 w-10 items-center justify-center rounded-2xl text-lg ${meta.avatarClass}`}
                      >
                        {meta.emoji}
                      </div>
                      <div>
                        <div className="flex items-center gap-1.5">
                          <h3 className="text-sm font-bold text-stone-900">{persona.name}</h3>
                          <RoleBadge type={persona.relationship_type} />
                        </div>
                        <p className="mt-0.5 text-[11px] text-stone-500">
                          대화 {persona.message_count}건 · 격리 기억 {persona.memory_count}건
                        </p>
                      </div>
                    </div>

                    <Link
                      href={`/chat/${persona.persona_id}`}
                      className="inline-flex items-center gap-1 rounded-xl bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                      채팅
                    </Link>
                  </div>

                  {/* Isolated Per-User Voice Status Bar */}
                  <div className="flex items-center justify-between gap-2 rounded-xl bg-stone-50 px-3 py-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        {persona.voice_mode === "REPLICATED" ? (
                          <Mic className="h-3.5 w-3.5 shrink-0 text-indigo-600" />
                        ) : (
                          <Volume2 className="h-3.5 w-3.5 shrink-0 text-stone-500" />
                        )}
                        <span className="truncate text-[11px] font-semibold text-stone-800">
                          {persona.voice_display_name || "기본 음색"}
                        </span>
                        <span
                          className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-bold ${
                            persona.voice_mode === "REPLICATED"
                              ? "bg-indigo-100 text-indigo-800"
                              : "bg-stone-200/80 text-stone-600"
                          }`}
                        >
                          {persona.voice_mode === "REPLICATED" ? "동의 복제" : "기본 프리셋"}
                        </span>
                      </div>
                      {persona.voice_mode === "REPLICATED" && persona.voice_id && (
                        <p className="mt-0.5 truncate font-mono text-[10px] text-stone-400">
                          ID: {persona.voice_id}
                        </p>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          setOpenVoicePersonaId(
                            openVoicePersonaId === persona.persona_id ? null : persona.persona_id
                          )
                        }
                        className="rounded-lg border border-indigo-200 bg-white px-2 py-1 text-[10px] font-semibold text-indigo-700 hover:bg-indigo-50"
                      >
                        {persona.voice_mode === "REPLICATED" ? "목소리 변경" : "목소리 등록"}
                      </button>
                      {persona.voice_mode === "REPLICATED" && (
                        <button
                          type="button"
                          disabled={deletingVoiceId === persona.persona_id}
                          onClick={() => handleDeleteVoice(persona.persona_id)}
                          aria-label="복제 음성 삭제"
                          className="rounded-lg border border-rose-200 bg-white p-1 text-rose-600 hover:bg-rose-50 disabled:opacity-50"
                        >
                          {deletingVoiceId === persona.persona_id ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Trash2 className="h-3 w-3" />
                          )}
                        </button>
                      )}
                    </div>
                  </div>

                  {openVoicePersonaId === persona.persona_id && session && (
                    <VoiceStudioCard
                      userId={session.user_id}
                      persona={persona}
                      consentScript={consentScript}
                      onClose={() => setOpenVoicePersonaId(null)}
                      onSuccess={handleVoiceRegistered}
                    />
                  )}

                  {/* 3-B Morning / Evening Proactive Buttons */}
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <button
                      type="button"
                      disabled={Boolean(triggeringKey)}
                      onClick={() => handleProactiveTrigger(persona.persona_id, "MORNING")}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50/80 py-2 text-xs font-semibold text-amber-900 transition hover:bg-amber-100/80 disabled:opacity-50"
                    >
                      {morningLoading ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Sun className="h-3.5 w-3.5 text-amber-600" />
                      )}
                      아침 인사 테스트
                    </button>

                    <button
                      type="button"
                      disabled={Boolean(triggeringKey)}
                      onClick={() => handleProactiveTrigger(persona.persona_id, "EVENING")}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50/70 py-2 text-xs font-semibold text-indigo-900 transition hover:bg-indigo-100/80 disabled:opacity-50"
                    >
                      {eveningLoading ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Moon className="h-3.5 w-3.5 text-indigo-600" />
                      )}
                      저녁 인사 테스트
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
