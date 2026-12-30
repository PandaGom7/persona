"""Gemini 3.8 TTS & Consented Per-User Voice Replication (single SDK: google-genai).

Architecture:
- Uses the exact same google-genai SDK (v1beta) and LLM_API_KEY as backend/llm.py.
- Supports two isolated voice modes per user's persona:
  1. PRESET: Role-tailored prebuilt Gemini voices (Charon / Puck / Kore) + 1-A style hints.
  2. REPLICATED: User uploads speaker source_audio + mandatory speaker consent_audio
     -> calls client.voices.create(store=True, voice={"type": "replicated", ...})
     -> persists the returned voice_id strictly scoped to (user_id, persona_id).
- Supports immediate deletion via client.voices.delete(id=voice_id).
- Falls back cleanly when LLM_API_KEY is unset so the full voice registration, isolation,
  TTS playback, and deletion UX can be demonstrated and verified immediately.
"""

from __future__ import annotations

import base64
import hashlib
import io
import logging
import math
import os
import struct
import sys
import wave
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from dotenv import load_dotenv

_BACKEND_DIR = str(Path(__file__).resolve().parent)
if _BACKEND_DIR not in sys.path:
    sys.path.insert(0, _BACKEND_DIR)

ROOT_DIR = Path(__file__).resolve().parent.parent
load_dotenv(ROOT_DIR / ".env")

logger = logging.getLogger("persona.voice")

DEFAULT_TTS_MODEL = "gemini-3.8-flash-lite-tts"
DEFAULT_VOICE_CLONE_MODEL = "gemini-3.8-flash-tts"

TTS_MODEL = os.getenv("TTS_MODEL", DEFAULT_TTS_MODEL).strip() or DEFAULT_TTS_MODEL
VOICE_CLONE_MODEL = (
    os.getenv("VOICE_CLONE_MODEL", DEFAULT_VOICE_CLONE_MODEL).strip()
    or DEFAULT_VOICE_CLONE_MODEL
)

MAX_AUDIO_BYTES = 10 * 1024 * 1024  # 10 MB per audio sample

ALLOWED_AUDIO_MIME_TYPES: frozenset[str] = frozenset(
    {
        "audio/wav",
        "audio/x-wav",
        "audio/wave",
        "audio/mpeg",
        "audio/mp3",
        "audio/mp4",
        "audio/m4a",
        "audio/x-m4a",
        "audio/ogg",
        "audio/webm",
        "audio/flac",
        "audio/aac",
    }
)

CONSENT_SCRIPT_TEXT = (
    "본인은 PERSONA 서비스에서 나의 목소리를 AI 음성으로 복제·생성하여 "
    "가족 및 지인과의 개인 대화에 사용하는 것에 명시적으로 동의합니다."
)

AI_VOICE_DISCLOSURE = (
    "이 음성은 인공지능(Gemini TTS)으로 합성된 음성입니다. "
    "복제 음성은 해당 사용자 계정의 지정된 페르소나에만 격리 적용되며 언제든 즉시 삭제할 수 있습니다."
)

DEFAULT_ROLE_VOICES: dict[str, dict[str, str]] = {
    "FAMILY_FATHER": {
        "voice_id": "Charon",
        "display_name": "따뜻하고 차분한 아빠 기본 음색 (Charon)",
        "style_prompt": "warm, calm, reassuring middle-aged father speaking Korean naturally",
    },
    "FRIEND": {
        "voice_id": "Puck",
        "display_name": "편안하고 친근한 친구 기본 음색 (Puck)",
        "style_prompt": "friendly, casual, empathetic close friend speaking Korean naturally",
    },
    "COWORKER": {
        "voice_id": "Kore",
        "display_name": "명료하고 정중한 동료 기본 음색 (Kore)",
        "style_prompt": "clear, composed, polite coworker speaking Korean naturally",
    },
}


def _get_api_key() -> str:
    return (os.getenv("LLM_API_KEY") or os.getenv("GEMINI_API_KEY") or "").strip()


def _get_v1beta_client():
    api_key = _get_api_key()
    if not api_key:
        return None
    try:
        from google import genai  # type: ignore

        return genai.Client(api_key=api_key, http_options={"api_version": "v1beta"})
    except Exception as exc:
        logger.warning("Failed to initialize google-genai v1beta client: %s", exc)
        return None


def get_default_role_voice(relationship_type: str) -> dict[str, str]:
    return DEFAULT_ROLE_VOICES.get(
        relationship_type,
        {
            "voice_id": "Kore",
            "display_name": "기본 한국어 음색 (Kore)",
            "style_prompt": "calm and natural Korean conversational voice",
        },
    )


def normalize_audio_mime(mime_type: str) -> str:
    cleaned = mime_type.split(";")[0].strip().lower()
    if cleaned in ("audio/x-wav", "audio/wave"):
        return "audio/wav"
    if cleaned == "audio/x-m4a":
        return "audio/m4a"
    if cleaned not in ALLOWED_AUDIO_MIME_TYPES:
        raise ValueError(
            f"지원하지 않는 오디오 형식입니다({mime_type}). WAV, MP3, M4A, OGG, WEBM 파일을 사용해 주세요."
        )
    return cleaned


def decode_and_validate_audio(audio_b64: str, mime_type: str, label: str) -> tuple[bytes, str]:
    if not audio_b64 or not audio_b64.strip():
        raise ValueError(f"{label} 오디오 데이터가 비어 있습니다.")

    raw_b64 = audio_b64.strip()
    if "," in raw_b64 and raw_b64.lower().startswith("data:"):
        raw_b64 = raw_b64.split(",", 1)[1]

    try:
        audio_bytes = base64.b64decode(raw_b64, validate=True)
    except Exception as exc:
        raise ValueError(f"{label} 오디오 Base64 디코딩에 실패했습니다.") from exc

    if len(audio_bytes) < 32:
        raise ValueError(f"{label} 오디오 파일이 너무 작습니다. 실제 음성 샘플을 업로드해 주세요.")
    if len(audio_bytes) > MAX_AUDIO_BYTES:
        raise ValueError(f"{label} 오디오 크기는 최대 10MB까지 업로드할 수 있습니다.")

    normalized_mime = normalize_audio_mime(mime_type)
    return audio_bytes, normalized_mime


def replicate_persona_voice(
    *,
    user_id: int,
    persona_id: int,
    display_name: str,
    source_audio_b64: str,
    source_mime_type: str,
    consent_audio_b64: str,
    consent_mime_type: str,
) -> dict[str, Any]:
    """Create a per-user persistent replicated voice profile via Gemini Voices API (store=True)."""
    source_bytes, source_mime = decode_and_validate_audio(
        source_audio_b64, source_mime_type, "원본 화자 음성"
    )
    consent_bytes, consent_mime = decode_and_validate_audio(
        consent_audio_b64, consent_mime_type, "화자 본인 동의 녹음"
    )

    clean_name = display_name.strip() or f"사용자 {user_id} 맞춤 음성"
    source_b64_clean = base64.b64encode(source_bytes).decode("ascii")
    consent_b64_clean = base64.b64encode(consent_bytes).decode("ascii")

    client = _get_v1beta_client()
    if client is not None:
        try:
            created = client.voices.create(
                store=True,
                voice={
                    "type": "replicated",
                    "model": VOICE_CLONE_MODEL,
                    "display_name": f"u{user_id}_p{persona_id}_{clean_name}"[:80],
                    "language_code": "ko-KR",
                    "replicated": {
                        "source_audio": {
                            "data": source_b64_clean,
                            "mime_type": source_mime,
                        },
                        "consent_audio": {
                            "data": consent_b64_clean,
                            "mime_type": consent_mime,
                        },
                    },
                },
            )
            voice_id = getattr(created, "id", None) or getattr(created, "key", None)
            if not voice_id:
                raise RuntimeError("Gemini Voices API did not return a voice_id.")
            expire_time = getattr(created, "expire_time", None) or (
                datetime.now(timezone.utc) + timedelta(days=365)
            )
            return {
                "voice_id": str(voice_id),
                "voice_display_name": clean_name,
                "voice_expires_at": expire_time,
                "tts_mode": "gemini",
                "voice_clone_model": VOICE_CLONE_MODEL,
            }
        except Exception as exc:
            logger.warning("Gemini voice replication failed, using demo fallback: %s", exc)

    # Deterministic demo fallback when LLM_API_KEY is unset (or remote call fails in offline demo)
    digest = hashlib.sha256(
        f"u{user_id}:p{persona_id}:{len(source_bytes)}:{len(consent_bytes)}".encode("utf-8")
        + source_bytes[:256]
        + consent_bytes[:256]
    ).hexdigest()[:12]
    return {
        "voice_id": f"voice_demo_u{user_id}_p{persona_id}_{digest}",
        "voice_display_name": clean_name,
        "voice_expires_at": datetime.now(timezone.utc) + timedelta(days=365),
        "tts_mode": "fallback",
        "voice_clone_model": VOICE_CLONE_MODEL,
    }


def delete_remote_voice(voice_id: str | None) -> bool:
    """Delete a Google-managed stored voice if applicable."""
    if not voice_id:
        return False
    if voice_id.startswith("voice_demo_") or not voice_id.startswith("voice_"):
        return False

    client = _get_v1beta_client()
    if client is None:
        return False

    try:
        # Gemini Voices API expects `voices/{id}` or `{id}` depending on path normalization
        clean_id = voice_id.removeprefix("voices/")
        client.voices.delete(id=clean_id)
        return True
    except Exception as exc:
        logger.warning("Failed to delete remote Gemini voice '%s': %s", voice_id, exc)
        return False


def _generate_fallback_wav(relationship_type: str, voice_mode: str) -> bytes:
    """Generate a subtle, valid PCM WAV audio chime for offline demo fallback."""
    sample_rate = 16000
    duration_sec = 0.55
    num_samples = int(sample_rate * duration_sec)

    base_freq = {
        "FAMILY_FATHER": 220.0,
        "FRIEND": 330.0,
        "COWORKER": 277.18,
    }.get(relationship_type, 261.63)
    if voice_mode == "REPLICATED":
        base_freq *= 1.06

    buf = io.BytesIO()
    with wave.open(buf, "wb") as wav_file:
        wav_file.setnchannels(1)
        wav_file.setsampwidth(2)
        wav_file.setframerate(sample_rate)
        frames = bytearray()
        for i in range(num_samples):
            t = i / sample_rate
            env = math.sin(math.pi * min(1.0, i / num_samples))
            # Soft two-note warm chime
            freq = base_freq if t < 0.25 else base_freq * 1.25
            val = 0.22 * env * math.sin(2 * math.pi * freq * t)
            frames.extend(struct.pack("<h", int(max(-1.0, min(1.0, val)) * 32767)))
        wav_file.writeframes(bytes(frames))
    return buf.getvalue()


def synthesize_persona_speech(
    *,
    text: str,
    voice_id: str,
    voice_mode: str,
    relationship_type: str,
    core_speech_style: str = "",
) -> dict[str, Any]:
    """Synthesize Korean TTS audio using Gemini 3.8 TTS with 1-A style metadata."""
    clean_text = text.strip()
    if not clean_text:
        raise ValueError("음성으로 변환할 텍스트가 비어 있습니다.")

    role_preset = get_default_role_voice(relationship_type)
    style_parts = [role_preset["style_prompt"]]
    if core_speech_style.strip():
        style_parts.append(f"preserve core speaking nuance: {core_speech_style.strip()[:120]}")
    style_prompt = "; ".join(style_parts)

    target_voice = voice_id or role_preset["voice_id"]
    can_call_gemini = not target_voice.startswith("voice_demo_")
    client = _get_v1beta_client() if can_call_gemini else None

    if client is not None:
        try:
            interaction = client.interactions.create(
                model=TTS_MODEL,
                input=[
                    {
                        "type": "user_input",
                        "content": [
                            {
                                "type": "text",
                                "text": clean_text,
                                "annotations": [
                                    {
                                        "type": "speech_metadata",
                                        "style": style_prompt,
                                    }
                                ],
                            }
                        ],
                    }
                ],
                response_format={"type": "audio"},
                generation_config={
                    "speech_config": [
                        {
                            "voice": target_voice,
                            "language": "ko-KR",
                        }
                    ]
                },
            )
            out_audio = getattr(interaction, "output_audio", None)
            if out_audio and getattr(out_audio, "data", None):
                audio_data = out_audio.data
                if isinstance(audio_data, bytes):
                    audio_b64 = base64.b64encode(audio_data).decode("ascii")
                else:
                    audio_b64 = str(audio_data)
                mime_type = getattr(out_audio, "mime_type", None) or "audio/wav"
                return {
                    "audio_base64": audio_b64,
                    "mime_type": mime_type,
                    "tts_model": TTS_MODEL,
                    "tts_mode": "gemini",
                }
        except Exception as exc:
            logger.warning("Gemini TTS synthesis failed, using fallback audio: %s", exc)

    wav_bytes = _generate_fallback_wav(relationship_type, voice_mode)
    return {
        "audio_base64": base64.b64encode(wav_bytes).decode("ascii"),
        "mime_type": "audio/wav",
        "tts_model": TTS_MODEL,
        "tts_mode": "fallback",
    }
