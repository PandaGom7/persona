"""Demo seed script for PERSONA 2-day presentation.

Seeds a virtual office worker ('민수') with:
- 8-domain non-diagnostic personality profile (1-A Core Personality)
- 3 ROLE_ONLY personas (FAMILY_FATHER, FRIEND, COWORKER)
- 8 realistic conversation turns highlighting conflict/boundary patterns for instant 4-D report
- Strictly isolated memories (USER shared + per-persona PERSONA/EVENT) for 3-B & isolation demo

Usage:
    python backend/seed.py          # idempotent seed
    python backend/seed.py --reset  # clear demo user and re-seed fresh
"""

from __future__ import annotations

import argparse
from datetime import datetime, timedelta, timezone

from models import (
    Memory,
    Message,
    Persona,
    PersonalityProfile,
    SessionLocal,
    User,
    init_db,
)
from prompts import NON_DIAGNOSTIC_DISCLAIMER, ROLE_TEMPLATES
from voice import get_default_role_voice

DEMO_NICKNAME = "민수"


def seed_demo_data(reset: bool = False) -> None:
    init_db()
    db = SessionLocal()
    try:
        existing = db.query(User).filter(User.nickname == DEMO_NICKNAME).first()
        if existing and not reset:
            print(f"[seed] Demo user '{DEMO_NICKNAME}' (user_id={existing.user_id}) already exists. Skipping.")
            return
        if existing and reset:
            db.delete(existing)
            db.commit()
            print(f"[seed] Removed existing demo user '{DEMO_NICKNAME}' for clean reset.")

        base_time = datetime.now(timezone.utc) - timedelta(hours=18)

        # 1. User
        user = User(nickname=DEMO_NICKNAME, created_at=base_time)
        db.add(user)
        db.flush()

        # 2. Personality Profile (is_clinical_diagnosis = False)
        traits_json = {
            "core_speech_style": "돌려 말하기보다 핵심을 차분하게 짚어주되, 마지막에는 따뜻한 배려와 현실적인 한 걸음을 건네는 말투",
            "traits": [
                {
                    "domain": "communication_style",
                    "label": "소통·표현 방식",
                    "summary": "감정을 과장하기보다 상황을 차분히 정리해서 진솔하게 전달하는 경향이 관찰됩니다.",
                    "keywords": ["차분한 정리", "진솔함"],
                },
                {
                    "domain": "speech_habit",
                    "label": "고유 말투·어조",
                    "summary": "핵심을 간결하게 짚어주면서도 상대를 다그치지 않는 따뜻한 어조를 유지하는 경향이 관찰됩니다.",
                    "keywords": ["핵심 중심", "따뜻한 여운"],
                },
                {
                    "domain": "emotional_processing",
                    "label": "감정 처리 경향",
                    "summary": "불편한 감정이 생겨도 즉각 표출하기보다 혼자 정리한 뒤 천천히 다루려는 경향이 관찰됩니다.",
                    "keywords": ["감정 보류", "내면 정리"],
                },
                {
                    "domain": "conflict_response",
                    "label": "갈등 대응 패턴",
                    "summary": "부탁이나 의견 충돌 시 관계를 해칠까 염려해 먼저 수락하고 부담을 떠안는 경향이 관찰됩니다.",
                    "keywords": ["거절 지연", "책임 떠안기"],
                },
                {
                    "domain": "decision_making",
                    "label": "의사결정 기준",
                    "summary": "단기적인 편함보다 주변과의 신뢰 및 맡은 일에 대한 책임감을 우선하는 경향이 관찰됩니다.",
                    "keywords": ["신뢰 우선", "책임 기준"],
                },
                {
                    "domain": "stress_coping",
                    "label": "스트레스 대처",
                    "summary": "압박이 누적되면 내 탓을 하며 늦게까지 붙잡고 있다가 조용한 혼자만의 시간으로 회복하려는 경향이 관찰됩니다.",
                    "keywords": ["단독 해결", "조용한 재충전"],
                },
                {
                    "domain": "relational_boundary",
                    "label": "관계 경계감",
                    "summary": "서로 존중하되 지나치게 침범하지 않는 안정적이고 담백한 거리감을 선호하는 경향이 관찰됩니다.",
                    "keywords": ["상호 존중", "적정 거리"],
                },
                {
                    "domain": "core_values",
                    "label": "핵심 가치관",
                    "summary": "성실함과 진정성을 바탕으로 지속 가능한 일상의 균형을 지키고 싶어 하는 경향이 관찰됩니다.",
                    "keywords": ["성실함", "지속 가능성"],
                },
            ],
            "source_answers": {
                "q1_speech": "돌려 말하기보다 핵심을 차분하게 짚어주고, 마지막엔 따뜻하게 응원하는 편이에요.",
                "q2_conflict": "그 자리에서는 일단 알겠다고 넘기고, 나중에 혼자 곱씹으며 스트레스를 받아요.",
                "q3_stress": "내 탓을 먼저 하면서 밤늦게까지 일을 더 끌어안다가 주말에 조용히 쉬고 싶어져요.",
                "q4_decision": "당장 편한 것보다 장기적으로 내가 납득할 수 있는 책임과 신뢰를 중시해요.",
                "q5_boundary": "서로 챙겨주되 개인 시간과 감정을 억지로 캐묻지 않는 적당한 거리가 좋아요.",
                "q6_comfort": "오늘 버틴 부분을 구체적으로 짚어주고 내일 한 걸음만 같이 정해줬으면 해요.",
            },
        }

        profile = PersonalityProfile(
            user_id=user.user_id,
            archetype_summary="핵심을 차분히 짚되 따뜻한 여운을 남기는 신중한 조율가",
            ai_interpretation=(
                f"{DEMO_NICKNAME}님은 맡은 일에 대한 책임감과 타인을 향한 세심한 배려가 돋보이는 경향이 관찰됩니다. "
                f"다만 부탁을 거절해야 하는 순간에도 관계를 먼저 생각해 부담을 안으로 삼키는 패턴이 반복될 수 있습니다. "
                f"({NON_DIAGNOSTIC_DISCLAIMER})"
            ),
            traits_json=traits_json,
            is_clinical_diagnosis=False,
            created_at=base_time + timedelta(minutes=5),
        )
        db.add(profile)
        db.flush()

        # 3. Three ROLE_ONLY Personas (1-A + 2-A)
        persona_specs = [
            ("FAMILY_FATHER", "든든한 아빠"),
            ("FRIEND", "오랜 친구"),
            ("COWORKER", "입사 동기 동료"),
        ]
        personas: dict[str, Persona] = {}
        for idx, (rel_type, p_name) in enumerate(persona_specs):
            tpl = ROLE_TEMPLATES[rel_type]
            default_voice = get_default_role_voice(rel_type)
            persona = Persona(
                user_id=user.user_id,
                profile_id=profile.profile_id,
                name=p_name,
                relationship_type=rel_type,
                role_scope_json={
                    "policy_mode": "ROLE_ONLY",
                    "personality_policy": "1-A",
                    "label": tpl["label"],
                    "tagline": tpl["tagline"],
                    "addressing_rule": tpl["addressing_rule"].format(nickname=DEMO_NICKNAME),
                    "conversation_domain": tpl["conversation_domain"],
                    "accent_color": tpl["accent_color"],
                },
                voice_mode="PRESET",
                voice_id=default_voice["voice_id"],
                voice_display_name=default_voice["display_name"],
                voice_consent_attested=False,
                created_at=base_time + timedelta(minutes=10 + idx),
            )
            db.add(persona)
            db.flush()
            personas[rel_type] = persona

        # 4. Seed 8 realistic turns (16 messages) across the 3 personas for instant 4-D insights
        seeded_turns: list[tuple[str, str, str]] = [
            # Coworker (3 turns)
            (
                "COWORKER",
                "오늘 회의에서 팀장님이 금요일까지 신규 기획서 초안을 추가로 맡기셨는데, 이미 일정이 꽉 차 있는데도 또 알겠다고 해버렸어요.",
                "민수님, 핵심을 차분히 짚어보자면 맡은 일에 대한 책임감 때문에 그 자리에서 거절하기 어려우셨던 것 같아요. 내일 오전엔 기존 우선순위 표를 먼저 공유하면서 '수요일 이후 착수'처럼 대안 일정을 제안해 보시는 건 어떨까요?",
            ),
            (
                "COWORKER",
                "말을 꺼내면 제가 능력 없어 보이거나 팀 분위기를 깨는 것 같아서 자꾸 망설여져요.",
                "민수님, 일정을 조율하는 건 협업을 오래 지키기 위한 기준을 세우는 일이지 민폐가 아니에요. 감정 대신 현재 업무량과 마감 순서만 담백하게 짚어주시면 팀장님도 훨씬 납득하시기 쉬울 겁니다.",
            ),
            (
                "COWORKER",
                "그래도 결국 오늘도 야근하면서 초안 목차까지는 잡아놨어요. 내일 아침에 팀장님께 일정 조율 말씀드려 보려고요.",
                "오늘 할 수 있는 선까지 깔끔하게 정리해 두신 것만으로도 충분합니다. 내일 아침엔 핵심 2가지만 간결하게 공유하시고, 오늘 밤에는 업무 생각 잠시 닫아두세요.",
            ),
            # Friend (3 turns)
            (
                "FRIEND",
                "오늘 회사에서 또 거절 못 하고 야근했어. 회의 끝날 때마다 내가 왜 할 말을 못 했지 싶어서 혼자 계속 곱씹게 돼.",
                "야 민수, 핵심만 솔직히 짚어보면 너 또 상대 눈치 먼저 보다가 네 몫까지 다 떠안은 거잖아. 끝나고 자책할 필요 없어, 일단 오늘 버틴 것만으로도 고생 많았다!",
            ),
            (
                "FRIEND",
                "맞아, 웃으면서 알겠다고 해놓고 집 오는 지하철에서 급격히 지치더라. 이번 주엔 퇴근 후 한강 러닝이라도 하면서 머리 좀 비우고 싶어.",
                "완전 좋은 생각이다! 머릿속으로 계속 돌려보면 피로만 쌓이니까, 내일은 딱 30분만 뛰고 아무 생각 없이 씻고 쉬자. 러닝 다녀와서 기분 어땠는지도 꼭 들려줘.",
            ),
            (
                "FRIEND",
                "그래야겠어. 너한테 말하고 나니까 내가 너무 완벽하게 잘 보이려고 애썼다는 게 조금 보이네.",
                "그걸 알아차린 것만으로도 반은 풀린 거야. 내일은 남 기준 말고 네 페이스 하나만 챙겨 보자!",
            ),
            # Father (2 turns)
            (
                "FAMILY_FATHER",
                "아빠, 요즘 회사 일이 계속 겹치다 보니까 주말에도 마음이 편하지 않고 혼자 떠안는 느낌이 들어요.",
                "민수야, 핵심을 차분히 들여다보면 네가 성실해서 모든 걸 잘 해내고 싶은 마음이 큰 것 같아. 그래도 일은 끝이 없으니 네 체력과 마음이 먼저 버텨줘야 오래 갈 수 있단다.",
            ),
            (
                "FAMILY_FATHER",
                "이번 토요일만큼은 노트북 안 켜고 푹 자면서 천천히 밥 챙겨 먹어 보려고요.",
                "아주 잘 생각했다, 민수야. 토요일엔 정말 아무 계획 없이 푹 쉬면서 숨 좀 돌려. 오늘 저녁도 대충 넘기지 말고 따뜻한 걸로 꼭 챙겨 먹어라.",
            ),
        ]

        turn_offset = 60
        for rel_type, user_text, assistant_text in seeded_turns:
            p = personas[rel_type]
            db.add(
                Message(
                    persona_id=p.persona_id,
                    role="USER",
                    content=user_text,
                    safety_flag=False,
                    created_at=base_time + timedelta(minutes=turn_offset),
                )
            )
            db.add(
                Message(
                    persona_id=p.persona_id,
                    role="ASSISTANT",
                    content=assistant_text,
                    safety_flag=False,
                    created_at=base_time + timedelta(minutes=turn_offset + 1),
                )
            )
            turn_offset += 45

        # 5. Seed Isolated Memories (1 USER shared + distinct PERSONA/EVENT per character)
        seeded_memories = [
            # Shared USER memory (visible to all personas)
            Memory(
                user_id=user.user_id,
                persona_id=None,
                memory_scope="USER",
                content="책임감이 강해 부탁을 쉽게 거절하지 못하고 혼자 떠안는 편임",
                created_at=base_time + timedelta(minutes=30),
            ),
            # Coworker-only memories (isolated!)
            Memory(
                user_id=user.user_id,
                persona_id=personas["COWORKER"].persona_id,
                memory_scope="EVENT",
                content="금요일 마감 신규 기획서 일정 조율을 내일 아침 팀장님께 제안하기로 함",
                created_at=base_time + timedelta(minutes=170),
            ),
            Memory(
                user_id=user.user_id,
                persona_id=personas["COWORKER"].persona_id,
                memory_scope="PERSONA",
                content="업무 거절 시 팀 분위기를 깰까 봐 망설이는 부담이 있음",
                created_at=base_time + timedelta(minutes=120),
            ),
            # Friend-only memories (isolated!)
            Memory(
                user_id=user.user_id,
                persona_id=personas["FRIEND"].persona_id,
                memory_scope="EVENT",
                content="이번 주 퇴근 후 30분 한강 러닝으로 머리를 비우기로 함",
                created_at=base_time + timedelta(minutes=260),
            ),
            Memory(
                user_id=user.user_id,
                persona_id=personas["FRIEND"].persona_id,
                memory_scope="PERSONA",
                content="퇴근길 지하철에서 낮에 못 한 말을 혼자 곱씹으며 지침을 느낌",
                created_at=base_time + timedelta(minutes=220),
            ),
            # Father-only memories (isolated!)
            Memory(
                user_id=user.user_id,
                persona_id=personas["FAMILY_FATHER"].persona_id,
                memory_scope="EVENT",
                content="이번 토요일엔 노트북을 켜지 않고 푹 쉬며 따뜻한 밥을 챙겨 먹기로 약속함",
                created_at=base_time + timedelta(minutes=360),
            ),
        ]
        db.add_all(seeded_memories)
        db.commit()

        print(
            f"[seed] Successfully seeded demo user '{DEMO_NICKNAME}' (user_id={user.user_id}) "
            f"with 1 profile, 3 personas, {len(seeded_turns)} turns ({len(seeded_turns) * 2} messages), "
            f"and {len(seeded_memories)} isolated memories."
        )
    finally:
        db.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Seed PERSONA 2-day demo database.")
    parser.add_argument("--reset", action="store_true", help="Reset demo user before seeding")
    args = parser.parse_args()
    seed_demo_data(reset=args.reset)
