"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, CheckCircle2, Loader2, Sparkles, Wand2 } from "lucide-react";
import { analyzePersonality, getMetaTemplates, saveStoredSession } from "@/lib/api";
import type { PersonalityProfile, PersonalityQuestion } from "@/lib/types";
import { NonDiagnosticBanner } from "@/components/NonDiagnosticBanner";

export default function OnboardingPage() {
  const [questions, setQuestions] = useState<PersonalityQuestion[]>([]);
  const [nickname, setNickname] = useState("");
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [loadingTemplates, setLoadingTemplates] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PersonalityProfile | null>(null);

  useEffect(() => {
    getMetaTemplates()
      .then((meta) => {
        setQuestions(meta.questions);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : "질문 목록을 불러오지 못했습니다.");
      })
      .finally(() => setLoadingTemplates(false));
  }, []);

  const fillDemoAnswers = () => {
    if (!nickname.trim()) {
      setNickname("지윤");
    }
    const filled: Record<string, string> = {};
    questions.forEach((q) => {
      filled[q.id] = q.examples[0] || q.placeholder;
    });
    setAnswers(filled);
  };

  const answeredCount = questions.filter((q) => (answers[q.id] || "").trim().length > 0).length;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!nickname.trim()) {
      setError("사용할 닉네임을 입력해 주세요.");
      return;
    }
    if (answeredCount < 3) {
      setError("최소 3개 이상의 문항에 답변해 주세요.");
      return;
    }

    setSubmitting(true);
    try {
      const profile = await analyzePersonality(nickname.trim(), answers);
      saveStoredSession({
        user_id: profile.user_id,
        nickname: profile.nickname,
        has_profile: true,
      });
      setResult(profile);
    } catch (err) {
      setError(err instanceof Error ? err.message : "성격 분석 요청에 실패했습니다.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5 px-4 pt-5 pb-8">
      <header className="space-y-1">
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700">
            <Sparkles className="h-3 w-3" />
            AI ① 성격 프로필 추출
          </span>
          {!result && questions.length > 0 && (
            <button
              type="button"
              onClick={fillDemoAnswers}
              className="inline-flex items-center gap-1 rounded-full border border-stone-200 bg-white px-2.5 py-1 text-[11px] font-medium text-stone-700 hover:bg-stone-50"
            >
              <Wand2 className="h-3 w-3 text-indigo-600" />
              예시 자동 채우기
            </button>
          )}
        </div>
        <h1 className="text-xl font-bold text-stone-900">나의 핵심 성격 온보딩</h1>
        <p className="text-xs leading-relaxed text-stone-500">
          6개의 핵심 질문으로 나의 고유 말투와 소통 경향을 분석합니다. 분석된 핵심 성격은
          아빠·친구·직장 동료 캐릭터 모두에 변형 없이 유지됩니다(1-A 정책).
        </p>
      </header>

      <NonDiagnosticBanner compact />

      {error && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-800">
          {error}
        </div>
      )}

      {result ? (
        <section className="space-y-4">
          <div className="rounded-3xl border border-indigo-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                <CheckCircle2 className="h-4 w-4" />
                {result.nickname}님의 프로필 생성 완료
              </span>
              <span className="rounded-full bg-stone-100 px-2 py-0.5 font-mono text-[10px] text-stone-600">
                mode: {result.llm_mode}
              </span>
            </div>

            <h2 className="mt-3 text-lg font-bold text-stone-900">
              {result.archetype_summary}
            </h2>

            {result.traits_json?.core_speech_style && (
              <div className="mt-3 rounded-2xl bg-indigo-50/80 p-3 text-xs leading-relaxed text-indigo-950">
                <p className="font-semibold text-indigo-800">1-A 불변 고유 말투</p>
                <p className="mt-1">{result.traits_json.core_speech_style}</p>
              </div>
            )}

            <p className="mt-3 text-xs leading-relaxed text-stone-600">
              {result.ai_interpretation}
            </p>
          </div>

          {/* 8 Domain Trait Cards */}
          <div className="space-y-2.5">
            <h3 className="text-sm font-bold text-stone-900">8개 영역 성격 경향성 요약</h3>
            <div className="grid grid-cols-1 gap-2.5">
              {(result.traits_json?.traits || []).map((trait) => (
                <div
                  key={trait.domain}
                  className="rounded-2xl border border-stone-200 bg-white p-3.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-stone-900">{trait.label}</span>
                    <div className="flex flex-wrap gap-1">
                      {trait.keywords.map((kw) => (
                        <span
                          key={kw}
                          className="rounded-full bg-stone-100 px-2 py-0.5 text-[10px] font-medium text-stone-600"
                        >
                          #{kw}
                        </span>
                      ))}
                    </div>
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-stone-600">
                    {trait.summary}
                  </p>
                </div>
              ))}
            </div>
          </div>

          <div className="flex gap-2 pt-2">
            <button
              type="button"
              onClick={() => setResult(null)}
              className="flex-1 rounded-2xl border border-stone-300 bg-white py-3 text-xs font-semibold text-stone-700 hover:bg-stone-50"
            >
              다시 입력하기
            </button>
            <Link
              href="/personas"
              className="flex flex-[2] items-center justify-center gap-1.5 rounded-2xl bg-indigo-600 py-3 text-xs font-bold text-white shadow-sm hover:bg-indigo-700"
            >
              <span>이 성격으로 페르소나 만들기</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </section>
      ) : loadingTemplates ? (
        <div className="space-y-3">
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-28 animate-pulse rounded-2xl bg-stone-200/70" />
          ))}
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Nickname Session Field */}
          <div className="rounded-2xl border border-stone-200 bg-white p-4">
            <label
              htmlFor="nickname"
              className="block text-xs font-bold text-stone-900"
            >
              닉네임 (간편 세션 ID)
            </label>
            <p className="mt-0.5 text-[11px] text-stone-500">
              별도 회원가입 없이 닉네임으로 내 프로필과 기억을 구분합니다.
            </p>
            <input
              id="nickname"
              type="text"
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              placeholder="예: 지윤, 수현"
              className="mt-2.5 w-full rounded-xl border border-stone-200 bg-stone-50 px-3 py-2.5 text-sm text-stone-900 outline-none transition focus:border-indigo-500 focus:bg-white"
            />
          </div>

          {/* 6 Questions */}
          {questions.map((q, idx) => (
            <div
              key={q.id}
              className="rounded-2xl border border-stone-200 bg-white p-4 space-y-2.5"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="text-[11px] font-bold text-indigo-600">
                    Q{idx + 1}. {q.title}
                  </span>
                  <p className="mt-0.5 text-xs font-semibold leading-snug text-stone-900">
                    {q.question}
                  </p>
                </div>
              </div>

              <textarea
                rows={2}
                value={answers[q.id] || ""}
                onChange={(e) =>
                  setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))
                }
                placeholder={q.placeholder}
                className="w-full resize-none rounded-xl border border-stone-200 bg-stone-50 p-2.5 text-xs leading-relaxed text-stone-900 outline-none transition focus:border-indigo-500 focus:bg-white"
              />

              <div className="flex flex-wrap gap-1.5">
                {q.examples.map((ex) => (
                  <button
                    key={ex}
                    type="button"
                    onClick={() =>
                      setAnswers((prev) => ({ ...prev, [q.id]: ex }))
                    }
                    className="rounded-lg border border-stone-200 bg-stone-50 px-2 py-1 text-left text-[11px] text-stone-600 transition hover:border-indigo-300 hover:bg-indigo-50/50 hover:text-indigo-900"
                  >
                    + {ex}
                  </button>
                ))}
              </div>
            </div>
          ))}

          <button
            type="submit"
            disabled={submitting}
            className="flex w-full items-center justify-center gap-2 rounded-2xl bg-indigo-600 py-3.5 text-sm font-bold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-60"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>8개 영역 성격 경향성 분석 중...</span>
              </>
            ) : (
              <>
                <Sparkles className="h-4 w-4" />
                <span>성격 프로필 확정하기 ({answeredCount}/{questions.length})</span>
              </>
            )}
          </button>
        </form>
      )}
    </div>
  );
}
