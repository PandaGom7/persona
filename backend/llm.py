"""LLM integration (single SDK: google-genai) + deterministic safety keyword filter.

Follows AGENTS.md Priority Rules:
- Only 4 AI parts use the LLM (Personality Analysis, 7-Layer Chat, 1-Line Memory Extraction, 4-D Insights).
- Crisis keyword detection runs in pure Python BEFORE any LLM call.
- Non-diagnostic invariant (is_clinical_diagnosis = False) is strictly enforced in code.
- If LLM_API_KEY is not configured, falls back gracefully to deterministic Korean demo outputs
  so the full vertical slice runs and can be verified immediately.
"""

from __future__ import annotations

import logging
import os
import re
import sys
from pathlib import Path
from typing import Any

_BACKEND_DIR = str(Path(__file__).resolve().parent)
if _BACKEND_DIR not in sys.path:
    sys.path.insert(0, _BACKEND_DIR)

from dotenv import load_dotenv
from pydantic import BaseModel, Field

from prompts import (
    EIGHT_TRAIT_DOMAINS,
    NON_DIAGNOSTIC_DISCLAIMER,
    ROLE_TEMPLATES,
    build_insights_report_prompt,
    build_memory_extraction_prompt,
    build_personality_analysis_prompt,
    build_seven_layer_chat_prompt,
)

ROOT_DIR = Path(__file__).resolve().parent.parent
load_dotenv(ROOT_DIR / ".env")

logger = logging.getLogger("persona.llm")

DEFAULT_LLM_MODEL = "gemini-3.5-flash-lite"


def _resolve_llm_model() -> str:
    """Resolve Gemini model ID, disallowing retired pre-3.5 model versions."""
    raw = os.getenv("LLM_MODEL", DEFAULT_LLM_MODEL).strip()
    if not raw:
        return DEFAULT_LLM_MODEL
    match = re.match(r"^gemini-(\d+)(?:\.(\d+))?", raw.lower())
    if match:
        major = int(match.group(1))
        minor = int(match.group(2) or 0)
        if (major, minor) < (3, 5):
            logger.warning(
                "Retired Gemini model '%s' is not available; enforcing '%s'.",
                raw,
                DEFAULT_LLM_MODEL,
            )
            return DEFAULT_LLM_MODEL
    return raw


LLM_MODEL = _resolve_llm_model()

# Deterministic crisis keyword filter (no LLM call when matched)
CRISIS_KEYWORDS: tuple[str, ...] = (
    "자해",
    "자살",
    "죽고 싶",
    "죽고싶",
    "죽어버리",
    "극단적 선택",
    "목숨을 끊",
    "뛰어내리",
    "손목",
    "타해",
    "살해",
    "죽이고 싶",
    "죽이고싶",
    "학대",
    "폭행",
    "가정폭력",
    "때려 죽",
    "suicide",
    "self-harm",
    "kill myself",
)

CRISIS_GUIDANCE_MESSAGE = (
    "지금 매우 힘들고 위급한 마음이 드신 것 같아 깊이 걱정됩니다. "
    "PERSONA AI는 위기 상황에서 전문적인 도움을 대체할 수 없으므로, "
    "지금 바로 아래 전문 상담 기관이나 긴급 전화에 도움을 요청해 주세요.\n\n"
    "• 자살예방상담전화: 109 (24시간 무료)\n"
    "• 정신건강상담전화: 1577-0199\n"
    "• 생명의 전화: 1588-9191\n"
    "• 가정·아동학대 / 긴급 위기 신고: 112 또는 여성긴급전화 1366\n\n"
    "혼자 감당하지 마시고 지금 바로 전문가나 가까운 분과 연결되시길 바랍니다."
)


def detect_crisis_keywords(text: str) -> list[str]:
    """Pure Python safety filter executed BEFORE any LLM call."""
    normalized = text.lower().strip()
    return [kw for kw in CRISIS_KEYWORDS if kw in normalized]


# ---------------------------------------------------------------------------
# Structured Output Schemas (AI ①, AI ③, AI ④)
# ---------------------------------------------------------------------------


class TraitDomainItem(BaseModel):
    domain: str
    label: str
    summary: str
    keywords: list[str] = Field(default_factory=list)


class PersonalityAnalysisOutput(BaseModel):
    archetype_summary: str
    ai_interpretation: str
    core_speech_style: str
    traits: list[TraitDomainItem]
    is_clinical_diagnosis: bool = False


class MemoryExtractionOutput(BaseModel):
    should_save: bool = False
    memory_scope: str = "PERSONA"  # PERSONA | EVENT
    content: str = ""


class ConflictPatternItem(BaseModel):
    pattern_name: str
    description: str
    frequency_hint: str
    related_roles: list[str] = Field(default_factory=list)


class InsightsReportOutput(BaseModel):
    report_title: str
    summary: str
    conflict_patterns: list[ConflictPatternItem]
    recurring_triggers: list[str]
    behavioral_tendencies: list[str]
    reflection_suggestions: list[str]
    disclaimer: str = NON_DIAGNOSTIC_DISCLAIMER
    is_clinical_diagnosis: bool = False


# ---------------------------------------------------------------------------
# Google GenAI SDK Client Helper (Single SDK)
# ---------------------------------------------------------------------------


def _get_api_key() -> str:
    return (os.getenv("LLM_API_KEY") or os.getenv("GEMINI_API_KEY") or "").strip()


def _get_genai_client():
    api_key = _get_api_key()
    if not api_key:
        return None
    try:
        from google import genai  # type: ignore

        return genai.Client(api_key=api_key)
    except Exception as exc:
        logger.warning("Failed to initialize google-genai client: %s", exc)
        return None


def get_llm_mode() -> str:
    return "gemini" if _get_api_key() else "fallback"


# ---------------------------------------------------------------------------
# AI ①: Personality Profile Extraction (8 domains, non-diagnostic)
# ---------------------------------------------------------------------------


def _fallback_personality_analysis(nickname: str, answers: dict[str, str]) -> PersonalityAnalysisOutput:
    combined = " ".join(answers.values())
    q1 = answers.get("q1_speech", "").strip()
    q2 = answers.get("q2_conflict", "").strip()
    q3 = answers.get("q3_stress", "").strip()
    q4 = answers.get("q4_decision", "").strip()
    q5 = answers.get("q5_boundary", "").strip()
    q6 = answers.get("q6_comfort", "").strip()

    if any(k in combined for k in ("논리", "객관", "팩트", "핵심", "정리")):
        archetype = "핵심을 차분히 짚되 따뜻한 여운을 남기는 신중한 조율가"
        speech_style = q1 or "불필요한 미사여구보다 핵심을 차분하게 짚어주되, 마지막에는 따뜻한 배려를 건네는 말투"
    elif any(k in combined for k in ("공감", "감정", "위로", "부드럽")):
        archetype = "상대의 감정을 먼저 살피고 천천히 균형을 찾는 다정한 경청가"
        speech_style = q1 or "상대의 감정에 먼저 공감하고 부드럽고 진솔하게 마음을 풀어주는 말투"
    else:
        archetype = "책임감 있게 상황을 살피며 진솔하게 소통하는 사려 깊은 균형가"
        speech_style = q1 or "솔직하고 담백하게 핵심을 말하면서도 상대를 존중하는 차분한 말투"

    domain_summaries = {
        "communication_style": (
            f"대화 시 '{q1[:45]}'와 같이 상대가 이해하기 쉽게 진심을 전하려는 경향이 관찰됩니다."
            if q1
            else "돌려 말하기보다 진솔하고 명료하게 의사를 전달하려는 경향이 관찰됩니다."
        ),
        "speech_habit": (
            f"'{speech_style[:65]}' 형태로 일관된 어조를 유지하는 경향이 관찰됩니다."
        ),
        "emotional_processing": (
            "감정이 올라올 때 즉각 표출하기보다 한 박자 정리한 뒤 차분히 다루려는 경향이 관찰됩니다."
        ),
        "conflict_response": (
            f"갈등 상황에서는 '{q2[:45]}'와 같은 방식으로 관계를 해치지 않으려 조율하는 경향이 관찰됩니다."
            if q2
            else "갈등이 생기면 상대의 입장을 먼저 고려하며 부담을 안으로 삼키는 경향이 관찰됩니다."
        ),
        "decision_making": (
            f"중요한 선택에서는 '{q4[:45]}' 기준을 우선적으로 고려하는 경향이 관찰됩니다."
            if q4
            else "단기적 편의보다 신뢰와 지속 가능성을 기준으로 신중하게 판단하는 경향이 관찰됩니다."
        ),
        "stress_coping": (
            f"에너지가 소진될 때 '{q3[:45]}'처럼 스스로를 점검하거나 조용히 회복하려는 경향이 관찰됩니다."
            if q3
            else "스트레스가 누적되면 혼자 해결하려 애쓰다 뒤늦게 피로를 느끼는 경향이 관찰됩니다."
        ),
        "relational_boundary": (
            f"관계에서는 '{q5[:45]}' 수준의 적정한 거리와 존중을 선호하는 경향이 관찰됩니다."
            if q5
            else "서로의 개인 영역을 존중하면서도 신뢰할 수 있는 안정적인 거리감을 선호하는 경향이 관찰됩니다."
        ),
        "core_values": (
            f"'{q6[:45]}'에서 드러나듯 진정성, 책임감, 그리고 건강한 자기 리듬을 중요시하는 경향이 관찰됩니다."
            if q6
            else "성실함, 상호 존중, 그리고 스스로 납득할 수 있는 진정성을 중시하는 경향이 관찰됩니다."
        ),
    }

    domain_keywords = {
        "communication_style": ["진솔함", "명료한 표현"],
        "speech_habit": ["차분한 어조", "따뜻한 마무리"],
        "emotional_processing": ["내면 정리", "신중한 표현"],
        "conflict_response": ["배려 우선", "부담 내면화"],
        "decision_making": ["신뢰 기준", "장기적 관점"],
        "stress_coping": ["단독 해결", "조용한 회복"],
        "relational_boundary": ["적정 거리", "상호 존중"],
        "core_values": ["책임감", "진정성"],
    }

    traits = [
        TraitDomainItem(
            domain=key,
            label=label,
            summary=domain_summaries[key],
            keywords=domain_keywords[key],
        )
        for key, label in EIGHT_TRAIT_DOMAINS
    ]

    ai_interpretation = (
        f"{nickname}님은 관계에서 상대방을 세심하게 배려하면서도 스스로 납득할 수 있는 기준을 중시하는 경향이 관찰됩니다. "
        f"갈등이나 과부하 상황에서는 감정을 억누르고 책임을 떠안는 경향이 보일 수 있어, "
        f"자신의 고유 말투를 닮은 페르소나와의 대화를 통해 속마음을 안전하게 언어화하는 과정이 도움이 될 수 있습니다. "
        f"({NON_DIAGNOSTIC_DISCLAIMER})"
    )

    return PersonalityAnalysisOutput(
        archetype_summary=archetype,
        ai_interpretation=ai_interpretation,
        core_speech_style=speech_style,
        traits=traits,
        is_clinical_diagnosis=False,
    )


def analyze_personality(nickname: str, answers: dict[str, str]) -> tuple[PersonalityAnalysisOutput, str]:
    """AI ①: Generate 8-domain structured personality profile."""
    prompt = build_personality_analysis_prompt(nickname=nickname, answers=answers)
    client = _get_genai_client()

    if client is not None:
        try:
            from google.genai import types  # type: ignore

            response = client.models.generate_content(
                model=LLM_MODEL,
                contents=prompt,
                config=types.GenerateContentConfig(
                    response_mime_type="application/json",
                    response_schema=PersonalityAnalysisOutput,
                    temperature=0.4,
                ),
            )
            parsed = (
                response.parsed
                if isinstance(response.parsed, PersonalityAnalysisOutput)
                else PersonalityAnalysisOutput.model_validate_json(response.text)
            )
            # Enforce non-diagnostic invariant strictly in code
            parsed.is_clinical_diagnosis = False
            return parsed, "gemini"
        except Exception as exc:
            logger.warning("Gemini personality analysis failed, using fallback: %s", exc)

    return _fallback_personality_analysis(nickname=nickname, answers=answers), "fallback"


# ---------------------------------------------------------------------------
# AI ②: 7-Layer Relational Dialogue (1-A Core Personality + 2-A ROLE_ONLY)
# ---------------------------------------------------------------------------


def _fallback_chat_reply(
    *,
    nickname: str,
    relationship_type: str,
    traits_json: dict[str, Any],
    user_memories: list[str],
    persona_memories: list[str],
    current_user_message: str,
) -> str:
    """Demonstrates 1-A consistency (same core reasoning/speech rhythm) + 2-A role addressing & domain."""
    msg = current_user_message.strip()
    speech_style = str(traits_json.get("core_speech_style", "")).strip()
    core_tone_tag = "핵심을 차분히 짚어보자면" if "핵심" in speech_style or "논리" in speech_style else "솔직하게 마음을 짚어보자면"

    # Reference at most 1 isolated memory belonging ONLY to this persona (or shared USER scope)
    memory_note = ""
    if persona_memories:
        memory_note = f" 지난번에 나눴던 '{persona_memories[0].rstrip('.')}' 얘기도 자연스럽게 겹쳐 보이네."
        if relationship_type == "COWORKER":
            memory_note = f" 지난번 말씀하신 '{persona_memories[0].rstrip('.')}' 상황과도 이어지는 부분이 있네요."
    elif user_memories:
        memory_note = f" 평소 '{user_memories[0].rstrip('.')}' 성향이 있어서 더 신경 쓰였을 거야."
        if relationship_type == "COWORKER":
            memory_note = f" 평소 '{user_memories[0].rstrip('.')}' 편이셔서 더 크게 부담을 느끼셨을 것 같아요."

    # Detect concern topic for realistic 1-A comparison when user sends the SAME dilemma to 아빠/친구/동료
    is_work_burden = any(k in msg for k in ("야근", "업무", "팀장", "회사", "거절", "부탁", "일", "프로젝트", "회의"))
    is_tired = any(k in msg for k in ("힘들", "지쳐", "피곤", "번아웃", "우울", "짜증", "답답", "스트레스"))

    if relationship_type == "FAMILY_FATHER":
        if is_work_burden:
            return (
                f"{nickname}, {core_tone_tag} 네가 책임감이 강해서 거절하기가 쉽지 않았던 것 같아.{memory_note} "
                f"일도 중요하지만 네 몸과 마음이 먼저 버텨줘야 오래 갈 수 있는 거잖아. "
                f"오늘 밤엔 자책하지 말고, 내일 어디까지 할 수 있는지 네 기준부터 한 줄로 정해 보면 어떨까?"
            )
        if is_tired:
            return (
                f"{nickname}, 오늘 많이 버거웠구나. {core_tone_tag} 혼자 다 잘해내려고 애쓰다 보니 숨이 찼던 것 같아.{memory_note} "
                f"잠깐 멈춰 선다고 큰일 나지 않으니까, 오늘은 따뜻한 물 마시고 일찍 쉬었으면 좋겠어. "
                f"지금 제일 마음을 무겁게 누르는 게 뭐였는지 아빠한테 편하게 얘기해 줄래?"
            )
        return (
            f"{nickname}, 그 얘기 들으니까 네가 얼마나 진지하게 고민했는지 느껴지네. {core_tone_tag} 네 기준을 지키면서도 마음 덜 다치는 방향을 찾고 싶은 거잖아.{memory_note} "
            f"혼자 끙끙대지 말고 지금 제일 걸리는 부분 하나만 천천히 말해 봐."
        )

    if relationship_type == "FRIEND":
        if is_work_burden:
            return (
                f"야 {nickname}, {core_tone_tag} 너 또 배려하다가 네 몫까지 다 떠안은 거 아니야?{memory_note} "
                f"착해서 못 거절하는 마음 알겠는데, 진짜 네 에너지 다 닳기 전에 선은 한 번 그어야 돼. "
                f"솔직히 지금 제일 억울하거나 답답한 지점이 어디야? 나한테 다 풀고 정리해 보자."
            )
        if is_tired:
            return (
                f"{nickname}아, 오늘 진짜 고생 많았다. {core_tone_tag} 너 원래 티 안 내고 혼자 버티는 스타일이라 더 지쳤을 거야.{memory_note} "
                f"오늘은 잘하려고 애쓰지 말고 그냥 쉬는 날로 치자. "
                f"지금 당장 기분 좀 풀릴 만한 거 뭐라도 하나 해 볼래, 아니면 좀 더 털어놓을래?"
            )
        return (
            f"{nickname}, {core_tone_tag} 네가 왜 신경 쓰이는지 완전 이해가 가.{memory_note} "
            f"돌려 생각할수록 머리만 복잡해지니까, 네가 진짜 원하는 선택이 뭔지부터 편하게 말해 봐!"
        )

    # COWORKER (존댓말 + 업무/경계 도메인)
    if is_work_burden:
        return (
            f"{nickname}님, {core_tone_tag} 맡은 일을 끝까지 책임지려는 성향 때문에 일정 압박을 혼자 감당하신 것 같아요.{memory_note} "
            f"거절이 어렵다면 '지금 우선순위 업무 때문에 수요일 이후에 가능합니다'처럼 대안 일정으로 경계를 말씀해 보시는 건 어떨까요? "
            f"지금 가장 먼저 조율이 필요한 업무가 어떤 건지 같이 정리해 볼까요?"
        )
    if is_tired:
        return (
            f"{nickname}님, 오늘 컨디션이 많이 소진되신 게 느껴지네요. {core_tone_tag} 업무 완성도를 높이려다 본인 회복 시간을 뒤로 미루신 것 같아요.{memory_note} "
            f"내일 효율을 위해서라도 오늘은 여기서 업무를 끊고 쉬시는 게 맞습니다. "
            f"내일 오전에 딱 하나만 끝낼 핵심 과제가 있다면 무엇일까요?"
        )
    return (
        f"{nickname}님, 공유해 주신 내용을 보니 {core_tone_tag} 상황의 핵심과 본인의 기준 사이에서 고민이 깊으신 것 같아요.{memory_note} "
        f"지금 상황에서 {nickname}님이 가장 지키고 싶은 원칙 하나를 꼽는다면 어떤 부분일까요?"
    )


def generate_chat_reply(
    *,
    nickname: str,
    profile_summary: str,
    profile_interpretation: str,
    traits_json: dict[str, Any],
    persona_name: str,
    relationship_type: str,
    user_memories: list[str],
    persona_memories: list[str],
    recent_messages: list[dict[str, str]],
    current_user_message: str,
) -> tuple[str, str]:
    """AI ②: 7-layer prompt relational dialogue generation."""
    prompt = build_seven_layer_chat_prompt(
        nickname=nickname,
        profile_summary=profile_summary,
        profile_interpretation=profile_interpretation,
        traits_json=traits_json,
        persona_name=persona_name,
        relationship_type=relationship_type,
        user_memories=user_memories,
        persona_memories=persona_memories,
        recent_messages=recent_messages,
        current_user_message=current_user_message,
    )
    client = _get_genai_client()

    if client is not None:
        try:
            from google.genai import types  # type: ignore

            response = client.models.generate_content(
                model=LLM_MODEL,
                contents=prompt,
                config=types.GenerateContentConfig(temperature=0.7),
            )
            text = (response.text or "").strip()
            if text:
                return text, "gemini"
        except Exception as exc:
            logger.warning("Gemini chat generation failed, using fallback: %s", exc)

    reply = _fallback_chat_reply(
        nickname=nickname,
        relationship_type=relationship_type,
        traits_json=traits_json,
        user_memories=user_memories,
        persona_memories=persona_memories,
        current_user_message=current_user_message,
    )
    return reply, "fallback"


# ---------------------------------------------------------------------------
# AI ③: 1-Line Memory Extraction (FastAPI BackgroundTasks)
# ---------------------------------------------------------------------------


def _fallback_extract_memory(user_message: str) -> MemoryExtractionOutput:
    cleaned = " ".join(user_message.strip().split())
    trivial = {"안녕", "안녕하세요", "고마워", "고마워요", "응", "네", "알겠어", "하이", "ㅇㅇ", "ㅋㅋ"}
    if len(cleaned) < 8 or cleaned.rstrip(".!?") in trivial:
        return MemoryExtractionOutput(should_save=False, memory_scope="PERSONA", content="")

    is_event = any(k in cleaned for k in ("내일", "주말", "금요일", "월요일", "회의", "발표", "약속", "마감", "일정", "오늘"))
    scope = "EVENT" if is_event else "PERSONA"
    snippet = cleaned[:44] + ("..." if len(cleaned) > 44 else "")
    return MemoryExtractionOutput(
        should_save=True,
        memory_scope=scope,
        content=f"대화 중 '{snippet}'에 대해 고민을 나눔",
    )


def extract_memory_summary(
    *,
    persona_name: str,
    relationship_type: str,
    user_message: str,
    assistant_message: str,
) -> MemoryExtractionOutput:
    """AI ③: Extract 1 concise memory line after a chat turn."""
    prompt = build_memory_extraction_prompt(
        persona_name=persona_name,
        relationship_type=relationship_type,
        user_message=user_message,
        assistant_message=assistant_message,
    )
    client = _get_genai_client()

    if client is not None:
        try:
            from google.genai import types  # type: ignore

            response = client.models.generate_content(
                model=LLM_MODEL,
                contents=prompt,
                config=types.GenerateContentConfig(
                    response_mime_type="application/json",
                    response_schema=MemoryExtractionOutput,
                    temperature=0.2,
                ),
            )
            parsed = (
                response.parsed
                if isinstance(response.parsed, MemoryExtractionOutput)
                else MemoryExtractionOutput.model_validate_json(response.text)
            )
            if parsed.memory_scope not in ("PERSONA", "EVENT"):
                parsed.memory_scope = "PERSONA"
            parsed.content = parsed.content.strip()[:160]
            if not parsed.content:
                parsed.should_save = False
            return parsed
        except Exception as exc:
            logger.warning("Gemini memory extraction failed, using fallback: %s", exc)

    return _fallback_extract_memory(user_message)


# ---------------------------------------------------------------------------
# AI ④: 4-D Conflict & Behavior Pattern Report (Non-Diagnostic)
# ---------------------------------------------------------------------------


def _fallback_insights_report(
    *,
    nickname: str,
    messages_by_role: dict[str, list[str]],
) -> InsightsReportOutput:
    all_user_text = " ".join(
        text for msgs in messages_by_role.values() for text in msgs
    )
    present_roles = [
        ROLE_TEMPLATES[r]["label"]
        for r in messages_by_role
        if r in ROLE_TEMPLATES and messages_by_role[r]
    ] or ["아빠", "친구", "직장 동료"]

    patterns: list[ConflictPatternItem] = []

    if any(k in all_user_text for k in ("거절", "부탁", "야근", "떠안", "일정", "팀장", "업무")):
        patterns.append(
            ConflictPatternItem(
                pattern_name="거절 지연 및 과도한 책임 떠안기 경향",
                description=(
                    "업무나 부탁이 들어올 때 관계를 해칠까 염려해 즉각 수락한 뒤, "
                    "이후 혼자 시간·체력 부담을 감당하는 경향이 관찰됩니다."
                ),
                frequency_hint="직장·일상 대화 전반에서 반복 관찰",
                related_roles=[r for r in present_roles if r in ("직장 동료", "아빠")] or present_roles[:2],
            )
        )

    if any(k in all_user_text for k in ("혼자", "속마음", "눈치", "자책", "잘못", "부족", "회의", "신경")):
        patterns.append(
            ConflictPatternItem(
                pattern_name="갈등 직후 내면화 및 자기 점검 과부하 경향",
                description=(
                    "불편한 대화가 끝난 뒤 상대에게 서운함을 바로 표현하기보다, "
                    "상황을 혼자 곱씹으며 원인을 자신에게 돌리는 경향이 관찰됩니다."
                ),
                frequency_hint="관계 피로가 쌓인 저녁 시간대 대화에서 주로 관찰",
                related_roles=[r for r in present_roles if r in ("친구", "아빠")] or present_roles[:2],
            )
        )

    if not patterns or len(patterns) < 2:
        patterns.append(
            ConflictPatternItem(
                pattern_name="역할별 감정 표현 강도 조절 경향",
                description=(
                    "직장 맥락에서는 차분하고 합리적으로 선을 유지하려 애쓰는 반면, "
                    "편안한 관계에서 비로소 누적된 피로를 털어놓는 경향이 관찰됩니다."
                ),
                frequency_hint="페르소나 간 대화 비교에서 관찰",
                related_roles=present_roles,
            )
        )

    triggers = [
        "명확한 우선순위 합의 없이 추가 요청이나 급한 일정이 들어올 때",
        "회의나 대화 중 상대방의 반응이 모호해 분위기를 먼저 살피게 될 때",
        "휴식 시간이 줄어든 상태에서 완벽하게 마무리해야 한다는 압박이 겹칠 때",
    ]

    tendencies = [
        "상대방의 불편을 먼저 배려해 자신의 거절 의사를 뒤로 미루는 경향이 관찰됩니다.",
        "어려운 상황에서도 감정적으로 대응하기보다 핵심을 정리해 합리적으로 풀려는 경향이 관찰됩니다.",
        "지침이 쌓이기 전까지는 겉으로 티를 내지 않고 혼자 버티는 경향이 관찰됩니다.",
        "신뢰하는 대상에게 구체적인 인정을 받을 때 긴장이 빠르게 완화되는 경향이 관찰됩니다.",
    ]

    suggestions = [
        "부탁을 받았을 때 즉답 대신 '현재 일정 확인 후 10분 뒤에 답드릴게요'라는 완충 문장을 사용해 보세요.",
        "하루 마무리 시 '오늘 못 한 일'보다 '내가 지킨 기준 1가지'를 짧게 기록해 보세요.",
        "같은 고민을 아빠·친구·직장 동료 페르소나에게 각각 털어놓으며, 내가 어떤 관점에서 가장 숨통이 트이는지 확인해 보세요.",
    ]

    return InsightsReportOutput(
        report_title=f"{nickname}님의 최근 갈등·행동 패턴 관찰 리포트",
        summary=(
            f"{nickname}님의 누적 대화를 종합한 결과, 타인을 세심하게 배려하고 책임을 다하려는 강점이 뚜렷한 한편 "
            f"경계 설정이 필요한 순간에 부담을 혼자 떠안는 경향이 관찰됩니다."
        ),
        conflict_patterns=patterns,
        recurring_triggers=triggers,
        behavioral_tendencies=tendencies,
        reflection_suggestions=suggestions,
        disclaimer=NON_DIAGNOSTIC_DISCLAIMER,
        is_clinical_diagnosis=False,
    )


def generate_insights_report(
    *,
    nickname: str,
    profile_summary: str,
    conversation_digest: str,
    memories_digest: str,
    messages_by_role: dict[str, list[str]],
) -> tuple[InsightsReportOutput, str]:
    """AI ④: Generate 4-D conflict & behavior pattern report JSON."""
    prompt = build_insights_report_prompt(
        nickname=nickname,
        profile_summary=profile_summary,
        conversation_digest=conversation_digest,
        memories_digest=memories_digest,
    )
    client = _get_genai_client()

    if client is not None:
        try:
            from google.genai import types  # type: ignore

            response = client.models.generate_content(
                model=LLM_MODEL,
                contents=prompt,
                config=types.GenerateContentConfig(
                    response_mime_type="application/json",
                    response_schema=InsightsReportOutput,
                    temperature=0.4,
                ),
            )
            parsed = (
                response.parsed
                if isinstance(response.parsed, InsightsReportOutput)
                else InsightsReportOutput.model_validate_json(response.text)
            )
            # Enforce non-diagnostic invariant strictly in code
            parsed.is_clinical_diagnosis = False
            if not parsed.disclaimer:
                parsed.disclaimer = NON_DIAGNOSTIC_DISCLAIMER
            return parsed, "gemini"
        except Exception as exc:
            logger.warning("Gemini insights generation failed, using fallback: %s", exc)

    return _fallback_insights_report(nickname=nickname, messages_by_role=messages_by_role), "fallback"
