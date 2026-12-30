"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Brain,
  Loader2,
  Mic,
  Send,
  Sparkles,
  Volume2,
  VolumeX,
} from "lucide-react";
import {
  ensureActiveSession,
  listPersonaMessages,
  listPersonas,
  sendChatMessage,
  synthesizePersonaTts,
} from "@/lib/api";
import type { ChatMessageItem, PersonaItem, UserSession } from "@/lib/types";
import { getRoleMeta, RoleBadge } from "@/components/RoleBadge";

const QUICK_PROMPTS = [
  "오늘 팀장님 추가 업무를 또 거절 못 하고 야근하게 됐어.",
  "회의 끝나고 내가 왜 할 말을 못 했지 싶어서 자꾸 혼자 곱씹게 돼.",
  "이번 주말엔 휴대폰 좀 내려놓고 쉬고 싶어.",
];

export default function ChatRoomPage() {
  const params = useParams<{ personaId: string }>();
  const personaId = Number(params?.personaId);

  const [session, setSession] = useState<UserSession | null>(null);
  const [personas, setPersonas] = useState<PersonaItem[]>([]);
  const [currentPersona, setCurrentPersona] = useState<PersonaItem | null>(null);
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);

  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [loading, setLoading] = useState(true);
  const [statusPill, setStatusPill] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [ttsLoadingMsgId, setTtsLoadingMsgId] = useState<number | null>(null);
  const [playingMsgId, setPlayingMsgId] = useState<number | null>(null);
  const [ttsNotice, setTtsNotice] = useState<string | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  const loadRoom = useCallback(async () => {
    if (!Number.isFinite(personaId)) {
      setError("잘못된 페르소나 ID입니다.");
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const active = await ensureActiveSession();
      if (!active) {
        setError("활성 사용자 세션이 없습니다. 온보딩을 먼저 진행해 주세요.");
        return;
      }
      setSession(active);

      const [pList, mList] = await Promise.all([
        listPersonas(active.user_id),
        listPersonaMessages(personaId, active.user_id),
      ]);
      setPersonas(pList);
      setCurrentPersona(pList.find((p) => p.persona_id === personaId) || null);
      setMessages(mList);
    } catch (err) {
      setError(err instanceof Error ? err.message : "대화 기록을 불러오지 못했습니다.");
    } finally {
      setLoading(false);
    }
  }, [personaId]);

  useEffect(() => {
    loadRoom();
  }, [loadRoom]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, sending]);

  const stopAudioPlayback = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      audioRef.current = null;
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    setPlayingMsgId(null);
  }, []);

  useEffect(() => {
    return () => {
      stopAudioPlayback();
    };
  }, [stopAudioPlayback]);

  const handlePlayTts = async (msg: ChatMessageItem) => {
    if (!session || !currentPersona) return;

    if (playingMsgId === msg.message_id) {
      stopAudioPlayback();
      return;
    }

    stopAudioPlayback();
    setTtsLoadingMsgId(msg.message_id);
    setError(null);
    setTtsNotice(null);

    try {
      const res = await synthesizePersonaTts(
        session.user_id,
        currentPersona.persona_id,
        msg.content
      );

      if (res.tts_mode === "gemini") {
        const audio = new Audio(`data:${res.mime_type};base64,${res.audio_base64}`);
        audioRef.current = audio;
        setPlayingMsgId(msg.message_id);
        setTtsNotice(
          `AI 합성 음성 재생 중 · ${res.voice_display_name} (${res.tts_model})`
        );
        audio.onended = () => setPlayingMsgId(null);
        audio.onerror = () => {
          setPlayingMsgId(null);
          setError("음성 파일 재생 중 오류가 발생했습니다.");
        };
        await audio.play();
      } else if (typeof window !== "undefined" && "speechSynthesis" in window) {
        const utter = new SpeechSynthesisUtterance(msg.content);
        utter.lang = "ko-KR";
        utter.pitch =
          currentPersona.relationship_type === "FAMILY_FATHER"
            ? 0.82
            : currentPersona.relationship_type === "FRIEND"
            ? 1.05
            : 0.96;
        utter.rate = 0.98;
        setPlayingMsgId(msg.message_id);
        setTtsNotice(
          `AI 합성 음성(데모 폴백 미리듣기) · ${res.voice_display_name} — .env에 LLM_API_KEY 설정 시 ${res.tts_model} 실제 복제 음성 재생`
        );
        utter.onend = () => setPlayingMsgId(null);
        utter.onerror = () => setPlayingMsgId(null);
        window.speechSynthesis.speak(utter);
      } else {
        const audio = new Audio(`data:${res.mime_type};base64,${res.audio_base64}`);
        audioRef.current = audio;
        setPlayingMsgId(msg.message_id);
        setTtsNotice(`AI 합성 음성(폴백 오디오) · ${res.voice_display_name}`);
        audio.onended = () => setPlayingMsgId(null);
        await audio.play();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "음성 합성에 실패했습니다.");
      setPlayingMsgId(null);
    } finally {
      setTtsLoadingMsgId(null);
    }
  };

  const handleSend = async (customText?: string) => {
    const text = (customText ?? input).trim();
    if (!text || !session || !currentPersona || sending) return;

    setSending(true);
    setError(null);
    setStatusPill(null);
    if (!customText) setInput("");

    try {
      const res = await sendChatMessage(session.user_id, currentPersona.persona_id, text);
      setMessages((prev) => [...prev, res.user_message, res.assistant_message]);

      if (res.safety_flag) {
        setStatusPill("위기 키워드 감지 · LLM 호출 생략 및 전문 상담 안내 반환");
      } else {
        setStatusPill(
          `격리 기억 ${res.used_memory_count}건 참조 · 1줄 기억 백그라운드 저장 요청 (${res.llm_mode})`
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "메시지 전송에 실패했습니다.");
      if (!customText) setInput(text);
    } finally {
      setSending(false);
    }
  };

  const roleMeta = currentPersona ? getRoleMeta(currentPersona.relationship_type) : null;

  return (
    <div className="flex min-h-[calc(100dvh-5rem)] flex-col">
      {/* Sticky Room Header */}
      <header className="sticky top-0 z-20 border-b border-stone-200/90 bg-white/95 px-3.5 pt-3 pb-2.5 backdrop-blur-md">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Link
              href="/"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-stone-600 hover:bg-stone-100"
              aria-label="홈으로 돌아가기"
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>
            {currentPersona ? (
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <h1 className="truncate text-sm font-bold text-stone-900">
                    {currentPersona.name}
                  </h1>
                  <RoleBadge type={currentPersona.relationship_type} />
                </div>
                <p className="truncate text-[10px] text-stone-500">
                  7계층 프롬프트 · 1-A 고유 성격 유지 · 기억 격리
                </p>
              </div>
            ) : (
              <span className="text-sm font-bold text-stone-900">채팅</span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {currentPersona && (
              <Link
                href="/personas"
                className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-[10px] font-semibold ${
                  currentPersona.voice_mode === "REPLICATED"
                    ? "bg-indigo-100 text-indigo-800"
                    : "bg-stone-100 text-stone-600"
                }`}
                title="페르소나 탭에서 맞춤 목소리 등록/변경"
              >
                {currentPersona.voice_mode === "REPLICATED" ? (
                  <Mic className="h-3 w-3" />
                ) : (
                  <Volume2 className="h-3 w-3" />
                )}
                {currentPersona.voice_mode === "REPLICATED" ? "복제 음성" : "기본 음색"}
              </Link>
            )}
            <Link
              href="/my"
              className="inline-flex shrink-0 items-center gap-1 rounded-full bg-stone-100 px-2.5 py-1 text-[10px] font-semibold text-stone-600 hover:bg-stone-200"
            >
              <Brain className="h-3 w-3 text-indigo-600" />
              기억
            </Link>
          </div>
        </div>

        {/* 1-A Quick Role Switcher for side-by-side comparison demo */}
        {personas.length > 1 && (
          <div className="mt-2 flex items-center gap-1.5 overflow-x-auto pb-0.5">
            <span className="shrink-0 text-[10px] font-medium text-stone-400">1-A 비교 전환:</span>
            {personas.map((p) => {
              const active = p.persona_id === personaId;
              const m = getRoleMeta(p.relationship_type);
              return (
                <Link
                  key={p.persona_id}
                  href={`/chat/${p.persona_id}`}
                  className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-medium transition ${
                    active
                      ? "bg-indigo-600 text-white"
                      : "border border-stone-200 bg-stone-50 text-stone-600 hover:bg-stone-100"
                  }`}
                >
                  {m.emoji} {p.name}
                </Link>
              );
            })}
          </div>
        )}
      </header>

      {/* Message Stream */}
      <div className="flex-1 space-y-3 px-4 py-4">
        {error && (
          <div className="rounded-2xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
            {error}
          </div>
        )}

        {loading ? (
          <div className="flex justify-center py-12 text-stone-400">
            <Loader2 className="h-5 w-5 animate-spin" />
          </div>
        ) : messages.length === 0 ? (
          <div className="rounded-3xl border border-stone-200 bg-white p-5 text-center space-y-2">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-2xl">
              {roleMeta?.emoji || "✨"}
            </div>
            <p className="text-sm font-bold text-stone-900">
              {currentPersona?.name}와의 첫 대화
            </p>
            <p className="text-xs leading-relaxed text-stone-500">
              나의 핵심 성격과 말투를 그대로 유지한 채, {roleMeta?.label} 역할의 호칭과
              관점으로 이야기합니다. 아래 예시 고민을 눌러 바로 테스트해 보세요.
            </p>
          </div>
        ) : (
          messages.map((msg) => {
            const isUser = msg.role === "USER";
            const isSafety = msg.safety_flag && !isUser;

            if (isSafety) {
              return (
                <div
                  key={msg.message_id}
                  className="rounded-2xl border border-rose-300 bg-rose-50 p-3.5 text-rose-950 shadow-sm"
                >
                  <div className="flex items-center gap-1.5 text-xs font-bold text-rose-800">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    <span>위기 안전 안내 (전문 상담 연결)</span>
                  </div>
                  <p className="mt-2 whitespace-pre-line text-xs leading-relaxed">
                    {msg.content}
                  </p>
                </div>
              );
            }

            return (
              <div
                key={msg.message_id}
                className={`flex ${isUser ? "justify-end" : "justify-start"}`}
              >
                <div
                  className={`max-w-[84%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed shadow-sm ${
                    isUser
                      ? "rounded-br-md bg-indigo-600 text-white"
                      : "rounded-bl-md border border-stone-200 bg-white text-stone-800"
                  }`}
                >
                  {!isUser && currentPersona && (
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <p className="text-[10px] font-semibold text-stone-400">
                        {currentPersona.name}
                      </p>
                      <button
                        type="button"
                        disabled={ttsLoadingMsgId === msg.message_id}
                        onClick={() => handlePlayTts(msg)}
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold transition ${
                          playingMsgId === msg.message_id
                            ? "bg-indigo-600 text-white"
                            : "bg-stone-100 text-stone-600 hover:bg-indigo-50 hover:text-indigo-700"
                        }`}
                      >
                        {ttsLoadingMsgId === msg.message_id ? (
                          <Loader2 className="h-2.5 w-2.5 animate-spin" />
                        ) : playingMsgId === msg.message_id ? (
                          <VolumeX className="h-2.5 w-2.5" />
                        ) : (
                          <Volume2 className="h-2.5 w-2.5" />
                        )}
                        {playingMsgId === msg.message_id ? "중지" : "음성 듣기"}
                      </button>
                    </div>
                  )}
                  <p className="whitespace-pre-line">{msg.content}</p>
                </div>
              </div>
            );
          })
        )}

        {sending && (
          <div className="flex justify-start">
            <div className="inline-flex items-center gap-2 rounded-2xl rounded-bl-md border border-stone-200 bg-white px-3.5 py-2.5 text-xs text-stone-500">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-600" />
              <span>7계층 맥락으로 답변을 정리하고 있어요...</span>
            </div>
          </div>
        )}

        {ttsNotice && (
          <div className="flex justify-center pt-1">
            <span className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-[10px] font-medium text-indigo-800">
              <Volume2 className="h-3 w-3 shrink-0 text-indigo-600" />
              {ttsNotice}
            </span>
          </div>
        )}

        {statusPill && (
          <div className="flex justify-center pt-1">
            <span className="inline-flex items-center gap-1 rounded-full bg-stone-200/70 px-3 py-1 text-[10px] font-medium text-stone-600">
              <Sparkles className="h-3 w-3 text-indigo-600" />
              {statusPill}
            </span>
          </div>
        )}

        <div ref={endRef} />
      </div>

      {/* Quick Prompts + Sticky Composer */}
      <div className="sticky bottom-16 z-20 border-t border-stone-200/90 bg-[#FAF9F6]/95 px-3.5 pt-2 pb-3 backdrop-blur-md">
        <div className="mb-2 flex gap-1.5 overflow-x-auto pb-0.5">
          {QUICK_PROMPTS.map((chip) => (
            <button
              key={chip}
              type="button"
              disabled={sending}
              onClick={() => handleSend(chip)}
              className="shrink-0 rounded-full border border-stone-200 bg-white px-2.5 py-1 text-[11px] text-stone-600 transition hover:border-indigo-300 hover:text-indigo-700 disabled:opacity-50"
            >
              “{chip.slice(0, 22)}...”
            </button>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSend();
          }}
          className="flex items-center gap-2"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="고민이나 오늘 있었던 일을 편하게 적어보세요..."
            disabled={sending || !currentPersona}
            className="flex-1 rounded-2xl border border-stone-300 bg-white px-3.5 py-2.5 text-xs text-stone-900 outline-none transition focus:border-indigo-500"
          />
          <button
            type="submit"
            disabled={sending || !input.trim() || !currentPersona}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-indigo-600 text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-50"
            aria-label="메시지 전송"
          >
            <Send className="h-4 w-4" />
          </button>
        </form>
      </div>
    </div>
  );
}
