"use client";

import { useEffect, useState } from "react";
import {
  BarChart3,
  CheckCircle2,
  Flame,
  Lightbulb,
  Loader2,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import { ensureActiveSession, generateInsightsReport } from "@/lib/api";
import type { InsightsReportResponse, UserSession } from "@/lib/types";
import { NonDiagnosticBanner } from "@/components/NonDiagnosticBanner";

export default function InsightsPage() {
  const [session, setSession] = useState<UserSession | null>(null);
  const [report, setReport] = useState<InsightsReportResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [initializing, setInitializing] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    ensureActiveSession()
      .then((active) => setSession(active))
      .catch((err) => setError(err instanceof Error ? err.message : "세션 확인 실패"))
      .finally(() => setInitializing(false));
  }, []);

  const handleGenerate = async () => {
    if (!session) return;
    setLoading(true);
    setError(null);
    try {
      const res = await generateInsightsReport(session.user_id);
      setReport(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "리포트 생성에 실패했습니다.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-5 px-4 pt-5 pb-8">
      <header className="space-y-1">
        <span className="inline-flex items-center gap-1 rounded-full bg-violet-50 px-2.5 py-0.5 text-[11px] font-semibold text-violet-700">
          <BarChart3 className="h-3 w-3" />
          AI ④ · 4-D 자기 이해 리포트
        </span>
        <h1 className="text-xl font-bold text-stone-900">갈등·행동 패턴 인사이트</h1>
        <p className="text-xs leading-relaxed text-stone-500">
          {session
            ? `${session.nickname}님의 누적 대화를 종합해 반복되는 갈등 트리거와 행동 경향성을 정리합니다.`
            : "대화 기록을 바탕으로 갈등 및 행동 패턴을 정리합니다."}
        </p>
      </header>

      {/* Always visible non-diagnostic banner */}
      <NonDiagnosticBanner disclaimer={report?.disclaimer} />

      {error && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-800">
          {error}
        </div>
      )}

      {/* Generate CTA */}
      <button
        type="button"
        disabled={loading || initializing || !session}
        onClick={handleGenerate}
        className="flex w-full items-center justify-center gap-2 rounded-2xl bg-stone-900 py-3.5 text-xs font-bold text-white shadow-sm transition hover:bg-stone-800 disabled:opacity-50"
      >
        {loading ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>누적 대화 패턴을 분석하고 있어요...</span>
          </>
        ) : (
          <>
            {report ? <RefreshCw className="h-4 w-4" /> : <Sparkles className="h-4 w-4" />}
            <span>
              {report
                ? "최신 대화로 4-D 리포트 다시 생성하기"
                : "4-D 갈등·행동 패턴 리포트 즉시 생성"}
            </span>
          </>
        )}
      </button>

      {report ? (
        <div className="space-y-4">
          {/* Summary Card */}
          <section className="rounded-3xl border border-violet-200 bg-white p-5 shadow-sm space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-stone-500">
              <span>
                분석 대화 {report.analyzed_message_count}건 · 페르소나{" "}
                {report.analyzed_persona_count}종
              </span>
              <span className="rounded-full bg-stone-100 px-2 py-0.5 font-mono text-[10px]">
                mode: {report.llm_mode}
              </span>
            </div>
            <h2 className="text-base font-bold text-stone-900">{report.report_title}</h2>
            <p className="text-xs leading-relaxed text-stone-600">{report.summary}</p>
          </section>

          {/* Conflict Patterns */}
          <section className="space-y-2.5">
            <h3 className="flex items-center gap-1.5 text-sm font-bold text-stone-900">
              <Flame className="h-4 w-4 text-amber-600" />
              관찰된 갈등 패턴
            </h3>
            {report.conflict_patterns.map((pattern, idx) => (
              <div
                key={idx}
                className="rounded-2xl border border-stone-200 bg-white p-4 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <h4 className="text-xs font-bold text-stone-900">{pattern.pattern_name}</h4>
                  <span className="shrink-0 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-medium text-amber-800">
                    {pattern.frequency_hint}
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-stone-600">{pattern.description}</p>
                {pattern.related_roles.length > 0 && (
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {pattern.related_roles.map((r) => (
                      <span
                        key={r}
                        className="rounded-full bg-stone-100 px-2 py-0.5 text-[10px] font-medium text-stone-600"
                      >
                        관련 역할: {r}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </section>

          {/* Recurring Triggers */}
          <section className="rounded-2xl border border-stone-200 bg-white p-4 space-y-2.5">
            <h3 className="text-xs font-bold text-stone-900">반복되는 스트레스·갈등 트리거</h3>
            <ul className="space-y-2">
              {report.recurring_triggers.map((trigger, i) => (
                <li
                  key={i}
                  className="flex items-start gap-2 rounded-xl bg-stone-50 p-2.5 text-xs leading-relaxed text-stone-700"
                >
                  <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-rose-100 text-[10px] font-bold text-rose-700">
                    {i + 1}
                  </span>
                  <span>{trigger}</span>
                </li>
              ))}
            </ul>
          </section>

          {/* Behavioral Tendencies */}
          <section className="rounded-2xl border border-stone-200 bg-white p-4 space-y-2.5">
            <h3 className="text-xs font-bold text-stone-900">행동 경향성 요약</h3>
            <ul className="space-y-2">
              {report.behavioral_tendencies.map((item, i) => (
                <li
                  key={i}
                  className="flex items-start gap-2 text-xs leading-relaxed text-stone-700"
                >
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-indigo-600" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </section>

          {/* Reflection Suggestions */}
          <section className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 space-y-2.5">
            <h3 className="flex items-center gap-1.5 text-xs font-bold text-emerald-900">
              <Lightbulb className="h-4 w-4 text-emerald-700" />
              자기 성찰을 위한 작은 실험 제안
            </h3>
            <ul className="space-y-2">
              {report.reflection_suggestions.map((tip, i) => (
                <li
                  key={i}
                  className="rounded-xl bg-white/90 p-2.5 text-xs leading-relaxed text-emerald-950"
                >
                  {i + 1}. {tip}
                </li>
              ))}
            </ul>
          </section>
        </div>
      ) : (
        <div className="rounded-3xl border border-dashed border-stone-300 bg-white p-6 text-center space-y-2">
          <p className="text-sm font-semibold text-stone-800">
            아직 생성된 리포트가 없습니다
          </p>
          <p className="text-xs leading-relaxed text-stone-500">
            위 버튼을 누르면 시드된 샘플 대화 또는 지금까지 나눈 대화를 즉시 집계해
            갈등·행동 패턴 리포트를 생성합니다.
          </p>
        </div>
      )}
    </div>
  );
}
