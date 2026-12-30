"""PERSONA 2-Day Vertical Slice Demo — FastAPI Single Backend.

Core 5 APIs (/api/v1):
1. POST /api/v1/personality/analyze  (AI ①)
2. POST /api/v1/personas             (1-A / 2-A ROLE_ONLY)
3. POST /api/v1/chat                 (Safety Filter -> 7-Layer AI ② -> BackgroundTasks AI ③)
4. POST /api/v1/proactive/trigger    (3-B Code-based morning/evening check-in from isolated memories)
5. POST /api/v1/insights/generate    (AI ④ 4-D conflict & behavior pattern report, is_clinical_diagnosis=False)

Auxiliary CRUD for demo UI:
- GET/DELETE /api/v1/memories (My tab memory inspection & deletion with isolation invariant)
- GET /api/v1/personas, GET /api/v1/personas/{persona_id}/messages
- GET /api/v1/personality/latest, POST /api/v1/users/session, GET /api/v1/meta/templates
"""

from __future__ import annotations

import sys
from contextlib import asynccontextmanager
from datetime import datetime
from pathlib import Path
from typing import Any, Literal

_BACKEND_DIR = str(Path(__file__).resolve().parent)
if _BACKEND_DIR not in sys.path:
    sys.path.insert(0, _BACKEND_DIR)

from fastapi import BackgroundTasks, Depends, FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from sqlalchemy import desc, or_
from sqlalchemy.orm import Session

from llm import (
    CRISIS_GUIDANCE_MESSAGE,
    LLM_MODEL,
    ConflictPatternItem,
    analyze_personality,
    detect_crisis_keywords,
    extract_memory_summary,
    generate_chat_reply,
    generate_insights_report,
    get_llm_mode,
)
from models import (
    Memory,
    Message,
    Persona,
    PersonalityProfile,
    SessionLocal,
    User,
    get_db,
    init_db,
    utc_now,
)
from prompts import (
    NON_DIAGNOSTIC_DISCLAIMER,
    PERSONALITY_QUESTIONS,
    ROLE_TEMPLATES,
    build_proactive_message,
)
from voice import (
    AI_VOICE_DISCLOSURE,
    CONSENT_SCRIPT_TEXT,
    DEFAULT_ROLE_VOICES,
    TTS_MODEL,
    VOICE_CLONE_MODEL,
    delete_remote_voice,
    get_default_role_voice,
    replicate_persona_voice,
    synthesize_persona_speech,
)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    yield


app = FastAPI(
    title="PERSONA 2-Day Demo API",
    version="0.1.0",
    description="나의 성격으로 만드는 관계형 AI 캐릭터 플랫폼 (1-A / 2-A / 3-B / 4-D)",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ---------------------------------------------------------------------------
# Pydantic Request / Response Schemas
# ---------------------------------------------------------------------------


class UserSessionRequest(BaseModel):
    nickname: str = Field(..., min_length=1, max_length=64)


class UserSummary(BaseModel):
    user_id: int
    nickname: str
    created_at: datetime
    has_profile: bool = False
    persona_count: int = 0


class PersonalityAnalyzeRequest(BaseModel):
    nickname: str = Field(..., min_length=1, max_length=64)
    answers: dict[str, str] = Field(..., min_length=1)


class PersonalityProfileResponse(BaseModel):
    profile_id: int
    user_id: int
    nickname: str
    archetype_summary: str
    ai_interpretation: str
    traits_json: dict[str, Any]
    is_clinical_diagnosis: Literal[False] = False
    disclaimer: str = NON_DIAGNOSTIC_DISCLAIMER
    llm_mode: str = "fallback"
    created_at: datetime


class PersonaCreateRequest(BaseModel):
    user_id: int
    relationship_type: Literal["FAMILY_FATHER", "FRIEND", "COWORKER"]
    name: str | None = Field(default=None, max_length=64)


class PersonaResponse(BaseModel):
    persona_id: int
    user_id: int
    profile_id: int
    name: str
    relationship_type: str
    role_scope_json: dict[str, Any]
    voice_mode: Literal["PRESET", "REPLICATED"] = "PRESET"
    voice_id: str | None = None
    voice_display_name: str | None = None
    voice_consent_attested: bool = False
    voice_consent_at: datetime | None = None
    voice_expires_at: datetime | None = None
    latest_message: str | None = None
    latest_message_at: datetime | None = None
    message_count: int = 0
    memory_count: int = 0
    created_at: datetime


class VoiceReplicateRequest(BaseModel):
    user_id: int
    display_name: str = Field(..., min_length=1, max_length=80)
    consent_confirmed: bool
    source_audio_base64: str = Field(..., min_length=32)
    source_mime_type: str = Field(default="audio/wav", max_length=64)
    consent_audio_base64: str = Field(..., min_length=32)
    consent_mime_type: str = Field(default="audio/wav", max_length=64)


class VoiceReplicateResponse(BaseModel):
    persona_id: int
    user_id: int
    voice_mode: Literal["REPLICATED"] = "REPLICATED"
    voice_id: str
    voice_display_name: str
    voice_consent_attested: Literal[True] = True
    voice_consent_at: datetime
    voice_expires_at: datetime | None = None
    voice_clone_model: str
    tts_mode: str
    ai_voice_disclosure: str = AI_VOICE_DISCLOSURE


class TtsSynthesizeRequest(BaseModel):
    user_id: int
    persona_id: int
    text: str = Field(..., min_length=1, max_length=1500)


class TtsSynthesizeResponse(BaseModel):
    persona_id: int
    user_id: int
    voice_mode: str
    voice_id: str
    voice_display_name: str
    audio_base64: str
    mime_type: str
    tts_model: str
    tts_mode: str
    ai_voice_disclosure: str = AI_VOICE_DISCLOSURE


class MessageItem(BaseModel):
    message_id: int
    persona_id: int
    role: str
    content: str
    safety_flag: bool
    created_at: datetime


class ChatRequest(BaseModel):
    user_id: int
    persona_id: int
    message: str = Field(..., min_length=1, max_length=2000)


class ChatResponse(BaseModel):
    user_message: MessageItem
    assistant_message: MessageItem
    safety_flag: bool
    triggered_keywords: list[str] = Field(default_factory=list)
    used_memory_count: int = 0
    memory_extraction_scheduled: bool = False
    llm_mode: str = "fallback"


class ProactiveTriggerRequest(BaseModel):
    user_id: int
    persona_id: int
    time_slot: Literal["MORNING", "EVENING"] = "MORNING"


class ProactiveTriggerResponse(BaseModel):
    persona_id: int
    persona_name: str
    relationship_type: str
    time_slot: Literal["MORNING", "EVENING"]
    message: MessageItem
    referenced_memories: list[str] = Field(default_factory=list)


class InsightsGenerateRequest(BaseModel):
    user_id: int


class InsightsGenerateResponse(BaseModel):
    user_id: int
    nickname: str
    report_title: str
    summary: str
    conflict_patterns: list[ConflictPatternItem]
    recurring_triggers: list[str]
    behavioral_tendencies: list[str]
    reflection_suggestions: list[str]
    disclaimer: str = NON_DIAGNOSTIC_DISCLAIMER
    is_clinical_diagnosis: Literal[False] = False
    analyzed_message_count: int
    analyzed_persona_count: int
    llm_mode: str = "fallback"


class MemoryResponse(BaseModel):
    memory_id: int
    user_id: int
    persona_id: int | None
    persona_name: str | None = None
    relationship_type: str | None = None
    memory_scope: str
    content: str
    created_at: datetime


# ---------------------------------------------------------------------------
# Internal Helpers (Memory Isolation Invariant + Background Memory Task)
# ---------------------------------------------------------------------------


def _get_isolated_memories(
    db: Session,
    *,
    user_id: int,
    persona_id: int,
    limit: int = 12,
) -> list[Memory]:
    """Memory Isolation Invariant:
    ALWAYS filter by user_id AND (persona_id == target OR memory_scope == 'USER').
    """
    return (
        db.query(Memory)
        .filter(
            Memory.user_id == user_id,
            or_(
                Memory.persona_id == persona_id,
                Memory.memory_scope == "USER",
            ),
        )
        .order_by(desc(Memory.created_at), desc(Memory.memory_id))
        .limit(limit)
        .all()
    )


def _extract_and_save_memory_task(
    *,
    user_id: int,
    persona_id: int,
    persona_name: str,
    relationship_type: str,
    user_message: str,
    assistant_message: str,
) -> None:
    """AI ③: Executed in FastAPI BackgroundTasks right after chat response."""
    extracted = extract_memory_summary(
        persona_name=persona_name,
        relationship_type=relationship_type,
        user_message=user_message,
        assistant_message=assistant_message,
    )
    if not extracted.should_save or not extracted.content.strip():
        return

    db = SessionLocal()
    try:
        # Avoid exact duplicate consecutive memories for the same persona
        existing = (
            db.query(Memory)
            .filter(
                Memory.user_id == user_id,
                Memory.persona_id == persona_id,
                Memory.content == extracted.content.strip(),
            )
            .first()
        )
        if existing:
            return

        db.add(
            Memory(
                user_id=user_id,
                persona_id=persona_id,
                memory_scope=extracted.memory_scope if extracted.memory_scope in ("PERSONA", "EVENT") else "PERSONA",
                content=extracted.content.strip(),
            )
        )
        db.commit()
    finally:
        db.close()


def _serialize_persona(db: Session, persona: Persona) -> PersonaResponse:
    latest_msg = (
        db.query(Message)
        .filter(Message.persona_id == persona.persona_id)
        .order_by(desc(Message.created_at), desc(Message.message_id))
        .first()
    )
    msg_count = db.query(Message).filter(Message.persona_id == persona.persona_id).count()
    mem_count = (
        db.query(Memory)
        .filter(
            Memory.user_id == persona.user_id,
            or_(Memory.persona_id == persona.persona_id, Memory.memory_scope == "USER"),
        )
        .count()
    )
    default_voice = get_default_role_voice(persona.relationship_type)
    v_mode: Literal["PRESET", "REPLICATED"] = (
        "REPLICATED" if persona.voice_mode == "REPLICATED" else "PRESET"
    )
    return PersonaResponse(
        persona_id=persona.persona_id,
        user_id=persona.user_id,
        profile_id=persona.profile_id,
        name=persona.name,
        relationship_type=persona.relationship_type,
        role_scope_json=persona.role_scope_json or {},
        voice_mode=v_mode,
        voice_id=persona.voice_id or default_voice["voice_id"],
        voice_display_name=persona.voice_display_name or default_voice["display_name"],
        voice_consent_attested=bool(persona.voice_consent_attested),
        voice_consent_at=persona.voice_consent_at,
        voice_expires_at=persona.voice_expires_at,
        latest_message=latest_msg.content if latest_msg else None,
        latest_message_at=latest_msg.created_at if latest_msg else None,
        message_count=msg_count,
        memory_count=mem_count,
        created_at=persona.created_at,
    )


def _get_or_create_user(db: Session, nickname: str) -> User:
    clean = nickname.strip()
    if not clean:
        raise HTTPException(status_code=400, detail="닉네임을 입력해 주세요.")
    user = db.query(User).filter(User.nickname == clean).first()
    if not user:
        user = User(nickname=clean)
        db.add(user)
        db.commit()
        db.refresh(user)
    return user


# ---------------------------------------------------------------------------
# Meta & Lightweight Nickname Session Endpoints
# ---------------------------------------------------------------------------


@app.get("/health")
def health_check():
    return {
        "status": "ok",
        "llm_mode": get_llm_mode(),
        "llm_model": LLM_MODEL,
        "tts_model": TTS_MODEL,
        "voice_clone_model": VOICE_CLONE_MODEL,
        "policies": {
            "personality": "1-A",
            "other_person_data": "2-A (ROLE_ONLY + Optional Consented Voice Isolation)",
            "proactive": "3-B (TRIGGER_BUTTON)",
            "insights": "4-D (NON_DIAGNOSTIC)",
        },
    }


@app.get("/api/v1/meta/templates")
def get_meta_templates():
    return {
        "questions": PERSONALITY_QUESTIONS,
        "role_templates": ROLE_TEMPLATES,
        "default_role_voices": DEFAULT_ROLE_VOICES,
        "voice_consent_script": CONSENT_SCRIPT_TEXT,
        "ai_voice_disclosure": AI_VOICE_DISCLOSURE,
        "non_diagnostic_disclaimer": NON_DIAGNOSTIC_DISCLAIMER,
        "llm_mode": get_llm_mode(),
        "tts_model": TTS_MODEL,
        "voice_clone_model": VOICE_CLONE_MODEL,
    }


@app.get("/api/v1/users", response_model=list[UserSummary])
def list_users(db: Session = Depends(get_db)):
    users = db.query(User).order_by(User.user_id.asc()).all()
    results: list[UserSummary] = []
    for u in users:
        has_profile = (
            db.query(PersonalityProfile)
            .filter(PersonalityProfile.user_id == u.user_id)
            .first()
            is not None
        )
        persona_count = db.query(Persona).filter(Persona.user_id == u.user_id).count()
        results.append(
            UserSummary(
                user_id=u.user_id,
                nickname=u.nickname,
                created_at=u.created_at,
                has_profile=has_profile,
                persona_count=persona_count,
            )
        )
    return results


@app.post("/api/v1/users/session", response_model=UserSummary)
def create_or_load_session(req: UserSessionRequest, db: Session = Depends(get_db)):
    user = _get_or_create_user(db, req.nickname)
    has_profile = (
        db.query(PersonalityProfile)
        .filter(PersonalityProfile.user_id == user.user_id)
        .first()
        is not None
    )
    persona_count = db.query(Persona).filter(Persona.user_id == user.user_id).count()
    return UserSummary(
        user_id=user.user_id,
        nickname=user.nickname,
        created_at=user.created_at,
        has_profile=has_profile,
        persona_count=persona_count,
    )


# ---------------------------------------------------------------------------
# Core API 1: POST /api/v1/personality/analyze (AI ①)
# ---------------------------------------------------------------------------


@app.post("/api/v1/personality/analyze", response_model=PersonalityProfileResponse)
def analyze_user_personality(req: PersonalityAnalyzeRequest, db: Session = Depends(get_db)):
    user = _get_or_create_user(db, req.nickname)
    analysis, llm_mode = analyze_personality(nickname=user.nickname, answers=req.answers)

    traits_payload = {
        "core_speech_style": analysis.core_speech_style,
        "traits": [t.model_dump() for t in analysis.traits],
        "source_answers": req.answers,
    }

    profile = PersonalityProfile(
        user_id=user.user_id,
        archetype_summary=analysis.archetype_summary,
        ai_interpretation=analysis.ai_interpretation,
        traits_json=traits_payload,
        is_clinical_diagnosis=False,  # Hardcoded non-diagnostic invariant
    )
    db.add(profile)
    db.commit()
    db.refresh(profile)

    return PersonalityProfileResponse(
        profile_id=profile.profile_id,
        user_id=user.user_id,
        nickname=user.nickname,
        archetype_summary=profile.archetype_summary,
        ai_interpretation=profile.ai_interpretation,
        traits_json=profile.traits_json,
        is_clinical_diagnosis=False,
        disclaimer=NON_DIAGNOSTIC_DISCLAIMER,
        llm_mode=llm_mode,
        created_at=profile.created_at,
    )


@app.get("/api/v1/personality/latest", response_model=PersonalityProfileResponse)
def get_latest_personality(user_id: int = Query(...), db: Session = Depends(get_db)):
    user = db.query(User).filter(User.user_id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="사용자를 찾을 수 없습니다.")
    profile = (
        db.query(PersonalityProfile)
        .filter(PersonalityProfile.user_id == user_id)
        .order_by(desc(PersonalityProfile.created_at), desc(PersonalityProfile.profile_id))
        .first()
    )
    if not profile:
        raise HTTPException(status_code=404, detail="아직 생성된 성격 프로필이 없습니다.")
    return PersonalityProfileResponse(
        profile_id=profile.profile_id,
        user_id=user.user_id,
        nickname=user.nickname,
        archetype_summary=profile.archetype_summary,
        ai_interpretation=profile.ai_interpretation,
        traits_json=profile.traits_json,
        is_clinical_diagnosis=False,
        disclaimer=NON_DIAGNOSTIC_DISCLAIMER,
        llm_mode=get_llm_mode(),
        created_at=profile.created_at,
    )


# ---------------------------------------------------------------------------
# Core API 2: POST /api/v1/personas (1-A / 2-A ROLE_ONLY)
# ---------------------------------------------------------------------------


@app.post("/api/v1/personas", response_model=PersonaResponse)
def create_persona(req: PersonaCreateRequest, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.user_id == req.user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="사용자를 찾을 수 없습니다.")

    profile = (
        db.query(PersonalityProfile)
        .filter(PersonalityProfile.user_id == user.user_id)
        .order_by(desc(PersonalityProfile.created_at), desc(PersonalityProfile.profile_id))
        .first()
    )
    if not profile:
        raise HTTPException(
            status_code=400,
            detail="먼저 성격 분석(온보딩)을 완료해야 페르소나를 생성할 수 있습니다.",
        )

    role_tpl = ROLE_TEMPLATES[req.relationship_type]
    persona_name = (req.name or "").strip() or role_tpl["default_name"]

    # 2-A ROLE_ONLY policy metadata — no real family/acquaintance PII
    role_scope = {
        "policy_mode": "ROLE_ONLY",
        "personality_policy": "1-A",
        "label": role_tpl["label"],
        "tagline": role_tpl["tagline"],
        "addressing_rule": role_tpl["addressing_rule"].format(nickname=user.nickname),
        "conversation_domain": role_tpl["conversation_domain"],
        "accent_color": role_tpl["accent_color"],
    }

    default_voice = get_default_role_voice(req.relationship_type)
    persona = Persona(
        user_id=user.user_id,
        profile_id=profile.profile_id,
        name=persona_name,
        relationship_type=req.relationship_type,
        role_scope_json=role_scope,
        voice_mode="PRESET",
        voice_id=default_voice["voice_id"],
        voice_display_name=default_voice["display_name"],
        voice_consent_attested=False,
    )
    db.add(persona)
    db.commit()
    db.refresh(persona)

    return _serialize_persona(db, persona)


@app.get("/api/v1/personas", response_model=list[PersonaResponse])
def list_personas(user_id: int = Query(...), db: Session = Depends(get_db)):
    personas = (
        db.query(Persona)
        .filter(Persona.user_id == user_id)
        .order_by(Persona.persona_id.asc())
        .all()
    )
    return [_serialize_persona(db, p) for p in personas]


@app.get("/api/v1/personas/{persona_id}/messages", response_model=list[MessageItem])
def list_persona_messages(
    persona_id: int,
    user_id: int = Query(...),
    db: Session = Depends(get_db),
):
    persona = (
        db.query(Persona)
        .filter(Persona.persona_id == persona_id, Persona.user_id == user_id)
        .first()
    )
    if not persona:
        raise HTTPException(status_code=404, detail="페르소나를 찾을 수 없습니다.")

    messages = (
        db.query(Message)
        .filter(Message.persona_id == persona_id)
        .order_by(Message.created_at.asc(), Message.message_id.asc())
        .all()
    )
    return [
        MessageItem(
            message_id=m.message_id,
            persona_id=m.persona_id,
            role=m.role,
            content=m.content,
            safety_flag=m.safety_flag,
            created_at=m.created_at,
        )
        for m in messages
    ]


# ---------------------------------------------------------------------------
# Core API 3: POST /api/v1/chat (Safety Filter + 7-Layer AI ② + Background AI ③)
# ---------------------------------------------------------------------------


@app.post("/api/v1/chat", response_model=ChatResponse)
def chat_with_persona(
    req: ChatRequest,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
):
    persona = (
        db.query(Persona)
        .filter(Persona.persona_id == req.persona_id, Persona.user_id == req.user_id)
        .first()
    )
    if not persona:
        raise HTTPException(status_code=404, detail="해당 사용자의 페르소나를 찾을 수 없습니다.")

    user = db.query(User).filter(User.user_id == req.user_id).first()
    profile = (
        db.query(PersonalityProfile)
        .filter(PersonalityProfile.profile_id == persona.profile_id)
        .first()
    )
    if not user or not profile:
        raise HTTPException(status_code=404, detail="사용자 또는 성격 프로필을 찾을 수 없습니다.")

    # Priority Rule 4: Crisis keyword check BEFORE any LLM call
    triggered = detect_crisis_keywords(req.message)
    if triggered:
        user_msg = Message(
            persona_id=persona.persona_id,
            role="USER",
            content=req.message.strip(),
            safety_flag=True,
        )
        assistant_msg = Message(
            persona_id=persona.persona_id,
            role="ASSISTANT",
            content=CRISIS_GUIDANCE_MESSAGE,
            safety_flag=True,
        )
        db.add_all([user_msg, assistant_msg])
        db.commit()
        db.refresh(user_msg)
        db.refresh(assistant_msg)
        return ChatResponse(
            user_message=MessageItem(
                message_id=user_msg.message_id,
                persona_id=user_msg.persona_id,
                role=user_msg.role,
                content=user_msg.content,
                safety_flag=True,
                created_at=user_msg.created_at,
            ),
            assistant_message=MessageItem(
                message_id=assistant_msg.message_id,
                persona_id=assistant_msg.persona_id,
                role=assistant_msg.role,
                content=assistant_msg.content,
                safety_flag=True,
                created_at=assistant_msg.created_at,
            ),
            safety_flag=True,
            triggered_keywords=triggered,
            used_memory_count=0,
            memory_extraction_scheduled=False,
            llm_mode="safety_bypass",
        )

    # Priority Rule 3: Strictly isolated memories (user_id + persona_id OR memory_scope='USER')
    isolated_memories = _get_isolated_memories(
        db,
        user_id=user.user_id,
        persona_id=persona.persona_id,
        limit=10,
    )
    user_memories = [m.content for m in isolated_memories if m.memory_scope == "USER"]
    persona_memories = [m.content for m in isolated_memories if m.memory_scope != "USER"]

    recent_rows = (
        db.query(Message)
        .filter(Message.persona_id == persona.persona_id, Message.safety_flag.is_(False))
        .order_by(desc(Message.created_at), desc(Message.message_id))
        .limit(8)
        .all()
    )
    recent_rows.reverse()
    recent_messages = [{"role": row.role, "content": row.content} for row in recent_rows]

    reply_text, llm_mode = generate_chat_reply(
        nickname=user.nickname,
        profile_summary=profile.archetype_summary,
        profile_interpretation=profile.ai_interpretation,
        traits_json=profile.traits_json or {},
        persona_name=persona.name,
        relationship_type=persona.relationship_type,
        user_memories=user_memories,
        persona_memories=persona_memories,
        recent_messages=recent_messages,
        current_user_message=req.message.strip(),
    )

    user_msg = Message(
        persona_id=persona.persona_id,
        role="USER",
        content=req.message.strip(),
        safety_flag=False,
    )
    assistant_msg = Message(
        persona_id=persona.persona_id,
        role="ASSISTANT",
        content=reply_text,
        safety_flag=False,
    )
    db.add_all([user_msg, assistant_msg])
    db.commit()
    db.refresh(user_msg)
    db.refresh(assistant_msg)

    # AI ③: Extract 1-line memory asynchronously via FastAPI BackgroundTasks
    background_tasks.add_task(
        _extract_and_save_memory_task,
        user_id=user.user_id,
        persona_id=persona.persona_id,
        persona_name=persona.name,
        relationship_type=persona.relationship_type,
        user_message=user_msg.content,
        assistant_message=assistant_msg.content,
    )

    return ChatResponse(
        user_message=MessageItem(
            message_id=user_msg.message_id,
            persona_id=user_msg.persona_id,
            role=user_msg.role,
            content=user_msg.content,
            safety_flag=False,
            created_at=user_msg.created_at,
        ),
        assistant_message=MessageItem(
            message_id=assistant_msg.message_id,
            persona_id=assistant_msg.persona_id,
            role=assistant_msg.role,
            content=assistant_msg.content,
            safety_flag=False,
            created_at=assistant_msg.created_at,
        ),
        safety_flag=False,
        triggered_keywords=[],
        used_memory_count=len(isolated_memories),
        memory_extraction_scheduled=True,
        llm_mode=llm_mode,
    )


# ---------------------------------------------------------------------------
# Core API 4: POST /api/v1/proactive/trigger (3-B Button Demo, Code-Based)
# ---------------------------------------------------------------------------


@app.post("/api/v1/proactive/trigger", response_model=ProactiveTriggerResponse)
def trigger_proactive_message(req: ProactiveTriggerRequest, db: Session = Depends(get_db)):
    persona = (
        db.query(Persona)
        .filter(Persona.persona_id == req.persona_id, Persona.user_id == req.user_id)
        .first()
    )
    if not persona:
        raise HTTPException(status_code=404, detail="페르소나를 찾을 수 없습니다.")

    user = db.query(User).filter(User.user_id == req.user_id).first()
    profile = (
        db.query(PersonalityProfile)
        .filter(PersonalityProfile.profile_id == persona.profile_id)
        .first()
    )
    if not user:
        raise HTTPException(status_code=404, detail="사용자를 찾을 수 없습니다.")

    # Priority Rule 3: Query 1-2 recent isolated memories ONLY
    isolated = _get_isolated_memories(
        db,
        user_id=user.user_id,
        persona_id=persona.persona_id,
        limit=2,
    )
    referenced = [m.content for m in isolated]
    core_speech_style = ""
    if profile and isinstance(profile.traits_json, dict):
        core_speech_style = str(profile.traits_json.get("core_speech_style", ""))

    proactive_text = build_proactive_message(
        nickname=user.nickname,
        relationship_type=persona.relationship_type,
        time_slot=req.time_slot,
        recent_memories=referenced,
        core_speech_style=core_speech_style,
    )

    msg = Message(
        persona_id=persona.persona_id,
        role="ASSISTANT",
        content=proactive_text,
        safety_flag=False,
    )
    db.add(msg)
    db.commit()
    db.refresh(msg)

    return ProactiveTriggerResponse(
        persona_id=persona.persona_id,
        persona_name=persona.name,
        relationship_type=persona.relationship_type,
        time_slot=req.time_slot,
        message=MessageItem(
            message_id=msg.message_id,
            persona_id=msg.persona_id,
            role=msg.role,
            content=msg.content,
            safety_flag=False,
            created_at=msg.created_at,
        ),
        referenced_memories=referenced,
    )


# ---------------------------------------------------------------------------
# Core API 5: POST /api/v1/insights/generate (AI ④ 4-D Report, Non-Diagnostic)
# ---------------------------------------------------------------------------


@app.post("/api/v1/insights/generate", response_model=InsightsGenerateResponse)
def generate_user_insights(req: InsightsGenerateRequest, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.user_id == req.user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="사용자를 찾을 수 없습니다.")

    profile = (
        db.query(PersonalityProfile)
        .filter(PersonalityProfile.user_id == user.user_id)
        .order_by(desc(PersonalityProfile.created_at), desc(PersonalityProfile.profile_id))
        .first()
    )
    personas = db.query(Persona).filter(Persona.user_id == user.user_id).all()
    persona_ids = [p.persona_id for p in personas]
    persona_map = {p.persona_id: p for p in personas}

    messages: list[Message] = []
    if persona_ids:
        messages = (
            db.query(Message)
            .filter(Message.persona_id.in_(persona_ids), Message.safety_flag.is_(False))
            .order_by(Message.created_at.asc(), Message.message_id.asc())
            .all()
        )

    if not messages:
        raise HTTPException(
            status_code=400,
            detail="리포트를 생성할 대화 기록이 아직 없습니다. 먼저 페르소나와 대화를 나눠보세요.",
        )

    memories = (
        db.query(Memory)
        .filter(Memory.user_id == user.user_id)
        .order_by(desc(Memory.created_at))
        .limit(15)
        .all()
    )

    messages_by_role: dict[str, list[str]] = {}
    digest_lines: list[str] = []
    for m in messages[-40:]:
        p = persona_map.get(m.persona_id)
        rel = p.relationship_type if p else "UNKNOWN"
        role_label = ROLE_TEMPLATES.get(rel, {}).get("label", rel)
        digest_lines.append(f"[{role_label}/{m.role}] {m.content}")
        if m.role == "USER":
            messages_by_role.setdefault(rel, []).append(m.content)

    memories_digest = "\n".join(f"- ({mem.memory_scope}) {mem.content}" for mem in memories) or "(저장된 기억 없음)"

    report, llm_mode = generate_insights_report(
        nickname=user.nickname,
        profile_summary=profile.archetype_summary if profile else "핵심 성격 프로필 미등록",
        conversation_digest="\n".join(digest_lines),
        memories_digest=memories_digest,
        messages_by_role=messages_by_role,
    )

    return InsightsGenerateResponse(
        user_id=user.user_id,
        nickname=user.nickname,
        report_title=report.report_title,
        summary=report.summary,
        conflict_patterns=report.conflict_patterns,
        recurring_triggers=report.recurring_triggers,
        behavioral_tendencies=report.behavioral_tendencies,
        reflection_suggestions=report.reflection_suggestions,
        disclaimer=NON_DIAGNOSTIC_DISCLAIMER,
        is_clinical_diagnosis=False,  # Hardcoded non-diagnostic invariant
        analyzed_message_count=len(messages),
        analyzed_persona_count=len(personas),
        llm_mode=llm_mode,
    )


# ---------------------------------------------------------------------------
# Auxiliary CRUD: GET / DELETE /api/v1/memories (My Tab Inspection & Deletion)
# ---------------------------------------------------------------------------


@app.get("/api/v1/memories", response_model=list[MemoryResponse])
def list_memories(
    user_id: int = Query(...),
    persona_id: int | None = Query(default=None),
    db: Session = Depends(get_db),
):
    query = db.query(Memory).filter(Memory.user_id == user_id)
    if persona_id is not None:
        # Strict memory isolation invariant when scoped to a persona
        query = query.filter(
            or_(Memory.persona_id == persona_id, Memory.memory_scope == "USER")
        )
    rows = query.order_by(desc(Memory.created_at), desc(Memory.memory_id)).all()

    personas = db.query(Persona).filter(Persona.user_id == user_id).all()
    persona_map = {p.persona_id: p for p in personas}

    return [
        MemoryResponse(
            memory_id=r.memory_id,
            user_id=r.user_id,
            persona_id=r.persona_id,
            persona_name=persona_map[r.persona_id].name if r.persona_id in persona_map else None,
            relationship_type=(
                persona_map[r.persona_id].relationship_type if r.persona_id in persona_map else None
            ),
            memory_scope=r.memory_scope,
            content=r.content,
            created_at=r.created_at,
        )
        for r in rows
    ]


@app.delete("/api/v1/memories/{memory_id}")
def delete_memory(memory_id: int, user_id: int = Query(...), db: Session = Depends(get_db)):
    row = (
        db.query(Memory)
        .filter(Memory.memory_id == memory_id, Memory.user_id == user_id)
        .first()
    )
    if not row:
        raise HTTPException(status_code=404, detail="삭제할 기억을 찾을 수 없습니다.")
    db.delete(row)
    db.commit()
    return {"deleted": True, "memory_id": memory_id}


# ---------------------------------------------------------------------------
# Per-User Consented Voice Replication & Gemini 3.8 TTS Synthesis
# ---------------------------------------------------------------------------


@app.post(
    "/api/v1/personas/{persona_id}/voice/replicate",
    response_model=VoiceReplicateResponse,
)
def register_replicated_voice(
    persona_id: int,
    req: VoiceReplicateRequest,
    db: Session = Depends(get_db),
):
    """Register a speaker-consented replicated voice strictly isolated to (user_id, persona_id)."""
    if not req.consent_confirmed:
        raise HTTPException(
            status_code=400,
            detail="화자 본인의 명시적 동의 확인(consent_confirmed=true)이 필요합니다.",
        )

    persona = (
        db.query(Persona)
        .filter(Persona.persona_id == persona_id, Persona.user_id == req.user_id)
        .first()
    )
    if not persona:
        raise HTTPException(status_code=404, detail="해당 사용자 계정의 페르소나를 찾을 수 없습니다.")

    previous_voice_id = persona.voice_id if persona.voice_mode == "REPLICATED" else None

    try:
        created = replicate_persona_voice(
            user_id=req.user_id,
            persona_id=persona.persona_id,
            display_name=req.display_name,
            source_audio_b64=req.source_audio_base64,
            source_mime_type=req.source_mime_type,
            consent_audio_b64=req.consent_audio_base64,
            consent_mime_type=req.consent_mime_type,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    now = utc_now()
    persona.voice_mode = "REPLICATED"
    persona.voice_id = created["voice_id"]
    persona.voice_display_name = created["voice_display_name"]
    persona.voice_consent_attested = True
    persona.voice_consent_at = now
    persona.voice_expires_at = created["voice_expires_at"]
    db.commit()
    db.refresh(persona)

    # Clean up previous remote voice slot if replaced
    if previous_voice_id and previous_voice_id != persona.voice_id:
        delete_remote_voice(previous_voice_id)

    return VoiceReplicateResponse(
        persona_id=persona.persona_id,
        user_id=persona.user_id,
        voice_mode="REPLICATED",
        voice_id=persona.voice_id,
        voice_display_name=persona.voice_display_name or req.display_name,
        voice_consent_attested=True,
        voice_consent_at=persona.voice_consent_at or now,
        voice_expires_at=persona.voice_expires_at,
        voice_clone_model=created["voice_clone_model"],
        tts_mode=created["tts_mode"],
        ai_voice_disclosure=AI_VOICE_DISCLOSURE,
    )


@app.delete("/api/v1/personas/{persona_id}/voice")
def delete_replicated_voice(
    persona_id: int,
    user_id: int = Query(...),
    db: Session = Depends(get_db),
):
    """Immediately delete a user's replicated voice (remote + DB) and restore default role voice."""
    persona = (
        db.query(Persona)
        .filter(Persona.persona_id == persona_id, Persona.user_id == user_id)
        .first()
    )
    if not persona:
        raise HTTPException(status_code=404, detail="해당 사용자 계정의 페르소나를 찾을 수 없습니다.")

    old_voice_id = persona.voice_id
    was_replicated = persona.voice_mode == "REPLICATED"
    remote_deleted = delete_remote_voice(old_voice_id) if was_replicated else False

    default_voice = get_default_role_voice(persona.relationship_type)
    persona.voice_mode = "PRESET"
    persona.voice_id = default_voice["voice_id"]
    persona.voice_display_name = default_voice["display_name"]
    persona.voice_consent_attested = False
    persona.voice_consent_at = None
    persona.voice_expires_at = None
    db.commit()

    return {
        "deleted": True,
        "persona_id": persona.persona_id,
        "previous_voice_id": old_voice_id,
        "remote_deleted": remote_deleted,
        "restored_voice_id": persona.voice_id,
        "voice_mode": "PRESET",
    }


@app.post("/api/v1/tts/synthesize", response_model=TtsSynthesizeResponse)
def synthesize_tts(req: TtsSynthesizeRequest, db: Session = Depends(get_db)):
    """Synthesize speech using ONLY the requesting user's isolated persona voice_id."""
    persona = (
        db.query(Persona)
        .filter(Persona.persona_id == req.persona_id, Persona.user_id == req.user_id)
        .first()
    )
    if not persona:
        raise HTTPException(status_code=404, detail="해당 사용자 계정의 페르소나를 찾을 수 없습니다.")

    profile = (
        db.query(PersonalityProfile)
        .filter(PersonalityProfile.profile_id == persona.profile_id)
        .first()
    )
    core_speech_style = ""
    if profile and isinstance(profile.traits_json, dict):
        core_speech_style = str(profile.traits_json.get("core_speech_style", ""))

    default_voice = get_default_role_voice(persona.relationship_type)
    active_voice_id = persona.voice_id or default_voice["voice_id"]
    active_display_name = persona.voice_display_name or default_voice["display_name"]
    active_voice_mode = persona.voice_mode or "PRESET"

    try:
        audio_res = synthesize_persona_speech(
            text=req.text,
            voice_id=active_voice_id,
            voice_mode=active_voice_mode,
            relationship_type=persona.relationship_type,
            core_speech_style=core_speech_style,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    return TtsSynthesizeResponse(
        persona_id=persona.persona_id,
        user_id=persona.user_id,
        voice_mode=active_voice_mode,
        voice_id=active_voice_id,
        voice_display_name=active_display_name,
        audio_base64=audio_res["audio_base64"],
        mime_type=audio_res["mime_type"],
        tts_model=audio_res["tts_model"],
        tts_mode=audio_res["tts_mode"],
        ai_voice_disclosure=AI_VOICE_DISCLOSURE,
    )
