import { ShieldAlert } from "lucide-react";

interface NonDiagnosticBannerProps {
  disclaimer?: string;
  compact?: boolean;
}

const DEFAULT_DISCLAIMER =
  "본 결과는 의학적·임상적 진단이 아니며(is_clinical_diagnosis = false), 대화 및 응답에서 관찰된 경향성을 자기 이해 목적으로 정리한 참고 자료입니다.";

export function NonDiagnosticBanner({
  disclaimer = DEFAULT_DISCLAIMER,
  compact = false,
}: NonDiagnosticBannerProps) {
  return (
    <div
      className={`rounded-2xl border border-amber-200 bg-amber-50/90 text-amber-950 ${
        compact ? "px-3 py-2.5" : "p-3.5"
      }`}
    >
      <div className="flex items-start gap-2.5">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
        <div className="space-y-1 text-xs leading-relaxed">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold text-amber-900">비진단 자기이해 안내</span>
            <span className="rounded-full bg-amber-200/80 px-2 py-0.5 font-mono text-[10px] font-medium text-amber-900">
              is_clinical_diagnosis: false
            </span>
          </div>
          <p className="text-amber-900/90">{disclaimer}</p>
        </div>
      </div>
    </div>
  );
}
