"use client";

import { useRef, useState } from "react";
import {
  AudioLines,
  Check,
  Loader2,
  Lock,
  Mic,
  ShieldCheck,
  Square,
  Upload,
  Wand2,
  X,
} from "lucide-react";
import { replicatePersonaVoice } from "@/lib/api";
import type { PersonaItem, VoiceReplicateResponse } from "@/lib/types";

interface AudioSlot {
  base64: string;
  mimeType: string;
  label: string;
}

interface VoiceStudioCardProps {
  userId: number;
  persona: PersonaItem;
  consentScript: string;
  onClose: () => void;
  onSuccess: (res: VoiceReplicateResponse) => void;
}

function createDemoWavBase64(freqHz: number): string {
  const sampleRate = 16000;
  const durationSec = 0.5;
  const numSamples = Math.floor(sampleRate * durationSec);
  const dataSize = numSamples * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i += 1) {
      view.setUint8(offset + i, s.charCodeAt(i));
    }
  };

  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, dataSize, true);

  for (let i = 0; i < numSamples; i += 1) {
    const t = i / sampleRate;
    const env = Math.sin((Math.PI * i) / numSamples);
    const sample = Math.max(
      -1,
      Math.min(1, 0.25 * env * Math.sin(2 * Math.PI * freqHz * t))
    );
    view.setInt16(44 + i * 2, Math.round(sample * 32767), true);
  }

  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = String(reader.result || "");
      const base64 = result.includes(",") ? result.split(",")[1] : result;
      resolve(base64);
    };
    reader.onerror = () => reject(new Error("오디오 파일을 읽는 중 오류가 발생했습니다."));
    reader.readAsDataURL(blob);
  });
}

export function VoiceStudioCard({
  userId,
  persona,
  consentScript,
  onClose,
  onSuccess,
}: VoiceStudioCardProps) {
  const defaultLabel =
    persona.relationship_type === "FAMILY_FATHER"
      ? "우리 아빠 목소리"
      : `${persona.name} 맞춤 목소리`;

  const [displayName, setDisplayName] = useState(
    persona.voice_mode === "REPLICATED" && persona.voice_display_name
      ? persona.voice_display_name
      : defaultLabel
  );
  const [sourceAudio, setSourceAudio] = useState<AudioSlot | null>(null);
  const [consentAudio, setConsentAudio] = useState<AudioSlot | null>(null);
  const [consentConfirmed, setConsentConfirmed] = useState(false);

  const [recordingTarget, setRecordingTarget] = useState<"source" | "consent" | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  const startRecording = async (target: "source" | "consent") => {
    setError(null);
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setError("현재 브라우저에서 마이크 녹음을 지원하지 않습니다. 파일 업로드를 이용해 주세요.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferredMime = MediaRecorder.isTypeSupported("audio/webm")
        ? "audio/webm"
        : MediaRecorder.isTypeSupported("audio/mp4")
        ? "audio/mp4"
        : "";
      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);

      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const mime = recorder.mimeType || "audio/webm";
        const blob = new Blob(chunksRef.current, { type: mime });
        try {
          const b64 = await blobToBase64(blob);
          const slot: AudioSlot = {
            base64: b64,
            mimeType: mime.split(";")[0],
            label: `브라우저 녹음 완료 (${Math.max(1, Math.round(blob.size / 1024))}KB)`,
          };
          if (target === "source") setSourceAudio(slot);
          else setConsentAudio(slot);
        } catch (err) {
          setError(err instanceof Error ? err.message : "녹음 변환에 실패했습니다.");
        }
        setRecordingTarget(null);
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecordingTarget(target);
    } catch {
      setError("마이크 권한이 거부되었거나 장치를 찾을 수 없습니다. 파일 업로드를 이용해 주세요.");
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      mediaRecorderRef.current.stop();
    }
  };

  const handleFileUpload = async (
    target: "source" | "consent",
    file: File | undefined
  ) => {
    if (!file) return;
    setError(null);
    if (file.size > 10 * 1024 * 1024) {
      setError("오디오 파일은 10MB 이하만 업로드할 수 있습니다.");
      return;
    }
    try {
      const base64 = await blobToBase64(file);
      const mimeType = (file.type || "audio/wav").split(";")[0];
      const slot: AudioSlot = {
        base64,
        mimeType,
        label: `${file.name} (${Math.max(1, Math.round(file.size / 1024))}KB)`,
      };
      if (target === "source") setSourceAudio(slot);
      else setConsentAudio(slot);
    } catch (err) {
      setError(err instanceof Error ? err.message : "파일 처리에 실패했습니다.");
    }
  };

  const fillDemoSample = (target: "source" | "consent") => {
    setError(null);
    const b64 = createDemoWavBase64(target === "source" ? 210 : 280);
    const slot: AudioSlot = {
      base64: b64,
      mimeType: "audio/wav",
      label: target === "source" ? "데모 테스트용 원본 샘플 (WAV)" : "데모 테스트용 동의 녹음 (WAV)",
    };
    if (target === "source") setSourceAudio(slot);
    else setConsentAudio(slot);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!sourceAudio || !consentAudio) {
      setError("원본 화자 음성과 화자 본인의 동의 녹음을 모두 준비해 주세요.");
      return;
    }
    if (!consentConfirmed) {
      setError("개인정보보호법 및 화자 본인 동의 확인에 체크해 주세요.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await replicatePersonaVoice(persona.persona_id, {
        user_id: userId,
        display_name: displayName.trim() || defaultLabel,
        consent_confirmed: true,
        source_audio_base64: sourceAudio.base64,
        source_mime_type: sourceAudio.mimeType,
        consent_audio_base64: consentAudio.base64,
        consent_mime_type: consentAudio.mimeType,
      });
      onSuccess(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "목소리 등록에 실패했습니다.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="mt-3 rounded-2xl border border-indigo-200 bg-indigo-50/50 p-3.5 space-y-3"
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="flex items-center gap-1.5 text-xs font-bold text-indigo-950">
            <AudioLines className="h-3.5 w-3.5 text-indigo-600" />
            본인 동의 기반 맞춤 목소리 등록 (계정 격리 저장)
          </p>
          <p className="mt-0.5 text-[11px] leading-snug text-indigo-900/75">
            Gemini 3.8 Voice Replication(`store=True`)으로 발급된 `voice_id`는 오직 내
            계정의 이 페르소나에만 격리 저장됩니다.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg p-1 text-stone-400 hover:bg-white hover:text-stone-700"
          aria-label="닫기"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] text-rose-800">
          {error}
        </div>
      )}

      {/* Voice Display Name */}
      <div>
        <label className="block text-[11px] font-semibold text-stone-700">
          목소리 이름
        </label>
        <input
          type="text"
          value={displayName}
          onChange={(e) => setDisplayName(e.target.value)}
          placeholder="예: 우리 아빠 목소리"
          className="mt-1 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs text-stone-900 outline-none focus:border-indigo-500"
        />
      </div>

      {/* Step 1: Source Audio */}
      <div className="rounded-xl border border-stone-200 bg-white p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold text-stone-900">
            1. 원본 화자 음성 (`source_audio`)
          </span>
          <button
            type="button"
            onClick={() => fillDemoSample("source")}
            className="inline-flex items-center gap-1 rounded-full bg-stone-100 px-2 py-0.5 text-[10px] font-medium text-stone-600 hover:bg-stone-200"
          >
            <Wand2 className="h-2.5 w-2.5" />
            테스트 샘플
          </button>
        </div>
        <p className="text-[10px] leading-relaxed text-stone-500">
          주변 소음이 적은 환경에서 자연스럽게 말한 10~30초 음성(WAV/MP3/M4A/WEBM)
        </p>

        <div className="flex flex-wrap gap-1.5">
          {recordingTarget === "source" ? (
            <button
              type="button"
              onClick={stopRecording}
              className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-2.5 py-1.5 text-[11px] font-semibold text-white"
            >
              <Square className="h-3 w-3 fill-current" />
              녹음 중지
            </button>
          ) : (
            <button
              type="button"
              disabled={recordingTarget !== null}
              onClick={() => startRecording("source")}
              className="inline-flex items-center gap-1 rounded-lg border border-stone-200 bg-stone-50 px-2.5 py-1.5 text-[11px] font-medium text-stone-700 hover:bg-stone-100 disabled:opacity-50"
            >
              <Mic className="h-3 w-3 text-indigo-600" />
              직접 녹음
            </button>
          )}

          <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-stone-200 bg-stone-50 px-2.5 py-1.5 text-[11px] font-medium text-stone-700 hover:bg-stone-100">
            <Upload className="h-3 w-3 text-indigo-600" />
            파일 업로드
            <input
              type="file"
              accept="audio/*"
              className="hidden"
              onChange={(e) => handleFileUpload("source", e.target.files?.[0])}
            />
          </label>
        </div>

        {sourceAudio && (
          <p className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700">
            <Check className="h-3.5 w-3.5" />
            {sourceAudio.label}
          </p>
        )}
      </div>

      {/* Step 2: Mandatory Speaker Consent Audio */}
      <div className="rounded-xl border border-amber-200 bg-white p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold text-amber-950">
            2. 화자 본인 구두 동의 녹음 (`consent_audio`, 필수)
          </span>
          <button
            type="button"
            onClick={() => fillDemoSample("consent")}
            className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-medium text-amber-800 hover:bg-amber-100"
          >
            <Wand2 className="h-2.5 w-2.5" />
            테스트 샘플
          </button>
        </div>
        <div className="rounded-lg bg-amber-50/90 p-2 text-[11px] leading-relaxed text-amber-950">
          “{consentScript}”
        </div>

        <div className="flex flex-wrap gap-1.5">
          {recordingTarget === "consent" ? (
            <button
              type="button"
              onClick={stopRecording}
              className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-2.5 py-1.5 text-[11px] font-semibold text-white"
            >
              <Square className="h-3 w-3 fill-current" />
              동의 녹음 중지
            </button>
          ) : (
            <button
              type="button"
              disabled={recordingTarget !== null}
              onClick={() => startRecording("consent")}
              className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50/60 px-2.5 py-1.5 text-[11px] font-medium text-amber-950 hover:bg-amber-100/70 disabled:opacity-50"
            >
              <Mic className="h-3 w-3 text-amber-700" />
              동의 문구 녹음
            </button>
          )}

          <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-amber-200 bg-amber-50/60 px-2.5 py-1.5 text-[11px] font-medium text-amber-950 hover:bg-amber-100/70">
            <Upload className="h-3 w-3 text-amber-700" />
            동의 파일 업로드
            <input
              type="file"
              accept="audio/*"
              className="hidden"
              onChange={(e) => handleFileUpload("consent", e.target.files?.[0])}
            />
          </label>
        </div>

        {consentAudio && (
          <p className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700">
            <Check className="h-3.5 w-3.5" />
            {consentAudio.label}
          </p>
        )}
      </div>

      {/* Step 3: Legal Consent Checkbox */}
      <label className="flex items-start gap-2 rounded-xl bg-white/90 p-2.5 text-[11px] leading-relaxed text-stone-700 cursor-pointer">
        <input
          type="checkbox"
          checked={consentConfirmed}
          onChange={(e) => setConsentConfirmed(e.target.checked)}
          className="mt-0.5 h-3.5 w-3.5 rounded border-stone-300 text-indigo-600"
        />
        <span>
          <strong className="text-stone-900">[필수] 화자 본인 동의 확인:</strong> 개인정보보호법상
          음성 생체정보의 AI 복제·합성 이용에 화자 본인의 명시적 동의를 받았으며, 합성 음성은
          내 계정에만 격리 보관되고 마이 탭에서 언제든 즉시 삭제할 수 있음을 확인합니다.
        </span>
      </label>

      <div className="flex items-center justify-between gap-2 pt-0.5">
        <span className="inline-flex items-center gap-1 text-[10px] text-indigo-800">
          <Lock className="h-3 w-3" />
          user_id={userId} · persona_id={persona.persona_id} 전용 격리
        </span>
        <button
          type="submit"
          disabled={submitting || !sourceAudio || !consentAudio || !consentConfirmed}
          className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-50"
        >
          {submitting ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              등록 중...
            </>
          ) : (
            <>
              <ShieldCheck className="h-3.5 w-3.5" />
              맞춤 목소리 등록
            </>
          )}
        </button>
      </div>
    </form>
  );
}
