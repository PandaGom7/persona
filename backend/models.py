"""SQLAlchemy 5-table schema for PERSONA 2-day vertical slice demo.

Tables:
1. users
2. personality_profiles (is_clinical_diagnosis always False)
3. personas (1-A / 2-A role metadata + per-user isolated voice profile columns)
4. messages
5. memories (isolated by user_id + persona_id or memory_scope='USER')
"""

from __future__ import annotations

import os
from datetime import datetime, timezone
from pathlib import Path
from typing import Generator

from dotenv import load_dotenv
from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    ForeignKey,
    Integer,
    JSON,
    String,
    Text,
    create_engine,
    text,
)
from sqlalchemy.orm import DeclarativeBase, Session, relationship, sessionmaker

ROOT_DIR = Path(__file__).resolve().parent.parent
load_dotenv(ROOT_DIR / ".env")

DEFAULT_DB_URL = f"sqlite:///{(ROOT_DIR / 'persona.db').as_posix()}"
RAW_DATABASE_URL = os.getenv("DATABASE_URL", "").strip()

if not RAW_DATABASE_URL:
    DATABASE_URL = DEFAULT_DB_URL
elif RAW_DATABASE_URL.startswith("sqlite:///./"):
    rel_path = RAW_DATABASE_URL.replace("sqlite:///./", "", 1)
    DATABASE_URL = f"sqlite:///{(ROOT_DIR / rel_path).as_posix()}"
else:
    DATABASE_URL = RAW_DATABASE_URL

connect_args = {"check_same_thread": False} if DATABASE_URL.startswith("sqlite") else {}

engine = create_engine(DATABASE_URL, connect_args=connect_args, future=True)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine, future=True)


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


class Base(DeclarativeBase):
    pass


class User(Base):
    __tablename__ = "users"

    user_id = Column(Integer, primary_key=True, index=True, autoincrement=True)
    nickname = Column(String(64), unique=True, nullable=False, index=True)
    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)

    profiles = relationship(
        "PersonalityProfile",
        back_populates="user",
        cascade="all, delete-orphan",
    )
    personas = relationship(
        "Persona",
        back_populates="user",
        cascade="all, delete-orphan",
    )
    memories = relationship(
        "Memory",
        back_populates="user",
        cascade="all, delete-orphan",
    )


class PersonalityProfile(Base):
    __tablename__ = "personality_profiles"

    profile_id = Column(Integer, primary_key=True, index=True, autoincrement=True)
    user_id = Column(Integer, ForeignKey("users.user_id", ondelete="CASCADE"), nullable=False, index=True)
    archetype_summary = Column(String(255), nullable=False)
    ai_interpretation = Column(Text, nullable=False)
    traits_json = Column(JSON, nullable=False)
    # Non-diagnostic invariant: always False
    is_clinical_diagnosis = Column(Boolean, default=False, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)

    user = relationship("User", back_populates="profiles")
    personas = relationship("Persona", back_populates="profile")


class Persona(Base):
    __tablename__ = "personas"

    persona_id = Column(Integer, primary_key=True, index=True, autoincrement=True)
    user_id = Column(Integer, ForeignKey("users.user_id", ondelete="CASCADE"), nullable=False, index=True)
    profile_id = Column(
        Integer,
        ForeignKey("personality_profiles.profile_id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    name = Column(String(64), nullable=False)
    # FAMILY_FATHER | FRIEND | COWORKER
    relationship_type = Column(String(32), nullable=False)
    # Role template metadata
    role_scope_json = Column(JSON, nullable=False)

    # Per-user isolated TTS voice profile (PRESET or consented REPLICATED voice_id)
    voice_mode = Column(String(16), default="PRESET", nullable=False)
    voice_id = Column(String(128), nullable=True)
    voice_display_name = Column(String(128), nullable=True)
    voice_consent_attested = Column(Boolean, default=False, nullable=False)
    voice_consent_at = Column(DateTime(timezone=True), nullable=True)
    voice_expires_at = Column(DateTime(timezone=True), nullable=True)

    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)

    user = relationship("User", back_populates="personas")
    profile = relationship("PersonalityProfile", back_populates="personas")
    messages = relationship(
        "Message",
        back_populates="persona",
        cascade="all, delete-orphan",
        order_by="Message.created_at",
    )
    memories = relationship(
        "Memory",
        back_populates="persona",
        cascade="all, delete-orphan",
    )


class Message(Base):
    __tablename__ = "messages"

    message_id = Column(Integer, primary_key=True, index=True, autoincrement=True)
    persona_id = Column(Integer, ForeignKey("personas.persona_id", ondelete="CASCADE"), nullable=False, index=True)
    # USER | ASSISTANT
    role = Column(String(16), nullable=False)
    content = Column(Text, nullable=False)
    safety_flag = Column(Boolean, default=False, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)

    persona = relationship("Persona", back_populates="messages")


class Memory(Base):
    __tablename__ = "memories"

    memory_id = Column(Integer, primary_key=True, index=True, autoincrement=True)
    user_id = Column(Integer, ForeignKey("users.user_id", ondelete="CASCADE"), nullable=False, index=True)
    # Nullable for memory_scope='USER' shared across personas
    persona_id = Column(Integer, ForeignKey("personas.persona_id", ondelete="CASCADE"), nullable=True, index=True)
    # USER | PERSONA | EVENT
    memory_scope = Column(String(16), nullable=False, index=True)
    content = Column(Text, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)

    user = relationship("User", back_populates="memories")
    persona = relationship("Persona", back_populates="memories")


def _ensure_sqlite_voice_columns() -> None:
    """Safely add voice columns to existing dev SQLite DBs without requiring Alembic."""
    if not DATABASE_URL.startswith("sqlite"):
        return
    expected_columns = {
        "voice_mode": "VARCHAR(16) NOT NULL DEFAULT 'PRESET'",
        "voice_id": "VARCHAR(128)",
        "voice_display_name": "VARCHAR(128)",
        "voice_consent_attested": "BOOLEAN NOT NULL DEFAULT 0",
        "voice_consent_at": "DATETIME",
        "voice_expires_at": "DATETIME",
    }
    with engine.begin() as conn:
        rows = conn.execute(text("PRAGMA table_info(personas)")).fetchall()
        existing = {row[1] for row in rows}
        for col_name, col_ddl in expected_columns.items():
            if col_name not in existing:
                conn.execute(text(f"ALTER TABLE personas ADD COLUMN {col_name} {col_ddl}"))


def init_db() -> None:
    """Create all 5 tables automatically without migrations."""
    Base.metadata.create_all(bind=engine)
    _ensure_sqlite_voice_columns()


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
