# AGENTS.md — PERSONA 2일 압축 데모 개발 지침서

본 문서는 **PERSONA (나의 성격으로 만드는 관계형 AI 캐릭터 플랫폼)**를 **2일 내 작동하는 End-to-End 데모(Vertical Slice)**로 완성하기 위한 에이전트 작업 지침서입니다.  
Spring Boot, Redis, Celery, Firebase, Alembic은 사용하지 않으며 **Next.js 모바일 웹 + FastAPI 단일 백엔드**로만 구현합니다.

## 1. 기술 스택 및 확정 정책

- **프론트엔드**: React / Next.js (TypeScript) + Tailwind CSS (`max-w-md mx-auto min-h-dvh` 모바일 화면 비율, 하단 5탭)
- **백엔드 + AI**: Python 3.11+ · FastAPI 단일 서버 (`google-genai` 또는 `openai` 중 준비된 SDK **1개**만 사용)
- **DB**: SQLite(즉시 실행) 또는 PostgreSQL 16 (`SQLAlchemy create_all`로 테이블 자동 생성, 마이그레이션 생략)
- **연계 문서**:
  - [PERSONA AI Persona 설계서 v1.1](https://docs.google.com/document/d/1iS3WeXgO8mvBqtM98qA52omzGgBUUe9D4IFNtJi48SM/edit)
  - [PERSONA DB ERD 및 REST API 명세서 v1.1](https://docs.google.com/document/d/1TZ-0VM7Ed-LCafzf14y4ucO0ba7-md0KRUFKEwuPee4/edit)

### W1 확정 의사결정 4건 (데모 반영 방식)

| 항목 | 확정안 | 2일 데모 구현 규칙 |
| --- | --- | --- |
| **1 (성격 반영)** | **1-A** | `Core Personality`와 고유 말투를 변형 없이 유지하고, 역할별 호칭·대화 도메인(`ROLE_TEMPLATES`)만 구분 |
| **2 (타인 정보)** | **2-A** | 관계 역할 템플릿 전용(`ROLE_ONLY`). 실제 가족·지인 정보 입력 UI/필드 없음 |
| **3 (선제 연락)** | **3-B** | 실제 Cron/푸시 대신 **"아침/저녁 인사 테스트" 버튼**으로 최근 기억 1~2건 기반 선제 메시지 생성 시연 |
| **4 (자기 이해)** | **4-D** | `seed.py` 샘플 대화 또는 누적 대화로 **갈등·행동 패턴 리포트** 즉시 생성 (`is_clinical_diagnosis = false` 고정) |

## 2. 에이전트 최우선 규칙

1. **AI 호출은 필수 4개 파트에만 집중**: 아래 3장의 4개 외(인증, 역할 템플릿, 스케줄 버튼, 위기 키워드 감지)는 단순 Python/상수 코드로 처리합니다.
2. **비진단·경향성 표현 강제**: 성격 프로필과 4-D 리포트는 항상 `is_clinical_diagnosis = false`를 반환하고, 단정형 대신 경향성 표현("~하는 경향이 관찰됩니다")을 사용합니다.
3. **메모리 격리 불변식**: `memories` 조회 시 반드시 `user_id`와 `persona_id`(또는 `memory_scope='USER'`) 조건을 걸어 캐릭터 간 기억 누출을 막습니다.
4. **위기 키워드 즉시 안내**: 자해·타해·학대 등 위험 키워드 감지 시 LLM 호출 없이 전문 상담 안내 문구를 즉시 반환합니다.
5. **실행 기반 보고**: API 동작과 빌드 성공 여부는 실제 실행(`uvicorn`, `curl`/OpenAPI `/docs`, `npm run build`)으로만 확인합니다.

## 3. AI 필수 4파트 vs 코드 처리 파트

| 구분 | 파트 | 모델 / 구현 방식 |
| --- | --- | --- |
| **AI ①** | 성격 프로필 추출 | 핵심 5~6문항 응답 → LLM Structured Output(JSON)으로 8개 영역 요약 생성 |
| **AI ②** | 7계층 관계형 대화 | `L1(정책) ~ L7(최근 대화)` 프롬프트 조립 → 캐릭터별 응답 생성 (기본 3종: 아빠/친구/직장 동료) |
| **AI ③** | 기억 1줄 요약 추출 | 채팅 응답 직후 `FastAPI BackgroundTasks`로 핵심 기억 1줄 추출·저장 |
| **AI ④** | 4-D 갈등·행동 패턴 리포트 | 대화 기록 집계 → 갈등 유형·반복 트리거·경향성 리포트 JSON 생성 |
| **코드** | 닉네임 세션 / 역할 템플릿 / 3-B 버튼 / 안전 필터 | JWT/OAuth 대신 닉네임 ID, 정적 dict(`ROLE_TEMPLATES`), 버튼 트리거, 키워드 필터 |

## 4. 압축 DB 스키마 (5개 테이블)

1. `users`: `user_id`, `nickname`, `created_at`
2. `personality_profiles`: `profile_id`, `user_id`, `archetype_summary`, `ai_interpretation`, `traits_json`, `is_clinical_diagnosis` (`false` 고정)
3. `personas`: `persona_id`, `user_id`, `profile_id`, `name`, `relationship_type` (`FAMILY_FATHER`/`FRIEND`/`COWORKER`), `role_scope_json` (`2-A ROLE_ONLY`)
4. `messages`: `message_id`, `persona_id`, `role` (`USER`/`ASSISTANT`), `content`, `safety_flag`, `created_at`
5. `memories`: `memory_id`, `user_id`, `persona_id` (Nullable: `USER` 공통 기억), `memory_scope` (`USER`/`PERSONA`/`EVENT`), `content`, `created_at`

## 5. 핵심 API 5개 (`/api/v1`)

| # | Method | Endpoint | 역할 |
| --- | --- | --- | --- |
| **1** | `POST` | `/api/v1/personality/analyze` | 5~6문항 답변 → 성격 프로필 JSON 생성·저장 (AI ①) |
| **2** | `POST` | `/api/v1/personas` | 1-A/2-A 기준 캐릭터(아빠·친구·직장 동료) 생성 및 목록 관리 |
| **3** | `POST` | `/api/v1/chat` | 7계층 프롬프트 응답 + 격리 기억 조회 + 백그라운드 1줄 기억 저장 (AI ②·③) |
| **4** | `POST` | `/api/v1/proactive/trigger` | 3-B 시연용 최근 기억 기반 정시 선제 메시지 즉시 생성 |
| **5** | `POST` | `/api/v1/insights/generate` | 4-D 갈등·행동 패턴 주간 리포트 즉시 생성 (AI ④, 비진단 고지 포함) |

*(보조 CRUD: `GET/DELETE /api/v1/memories`는 마이 탭 기억 확인/삭제 시연용으로 같은 라우터에 10줄 내 추가)*

## 6. 2일 데모 디렉터리 구조

```text
persona-demo/
  AGENTS.md                  # 본 2일 압축 지침서
  .env                       # LLM_API_KEY, DATABASE_URL

  backend/                   # FastAPI 단일 백엔드
    requirements.txt         # fastapi, uvicorn, sqlalchemy, google-genai(또는 openai), pydantic, python-dotenv
    main.py                  # FastAPI 앱 + 5개 API + CORS(localhost:3000)
    models.py                # SQLAlchemy 5개 테이블 + create_all
    prompts.py               # AI 필수 4파트 프롬프트 + ROLE_TEMPLATES 상수
    llm.py                   # LLM SDK 직접 호출 + 안전 키워드 필터
    seed.py                  # 발표용 가상 직장인 대화 6~8턴 시드 스크립트

  web/                       # Next.js 모바일 화면 스타일 웹
    src/app/
      layout.tsx             # max-w-md 중앙 모바일 프레임 + 하단 5탭
      page.tsx               # 1. 홈 (페르소나 카드·최근 대화)
      onboarding/page.tsx    # 성격 5~6문항 → 프로필 확정
      personas/page.tsx      # 2. 페르소나 생성 + 3-B 아침/저녁 인사 테스트 버튼
      chat/[personaId]/page.tsx  # 3. 채팅 (일반 JSON 응답)
      insights/page.tsx      # 4. 4-D 갈등·행동 패턴 리포트 + 비진단 배너
      my/page.tsx            # 5. 기억 목록 확인·삭제
```

## 7. 2일 타임박스 실행 순서

- **Day 1 (백엔드 + AI 4파트 완성)**
  1. `models.py` 작성 → 5개 테이블 자동 생성 확인
  2. `llm.py`·`prompts.py` 작성 → `ROLE_TEMPLATES` + AI 필수 4개 프롬프트 연결
  3. `main.py` 작성 → 핵심 API 5개 구현 후 `uvicorn main:app --reload` 및 `/docs` 검증
  4. `seed.py` 실행 → 발표용 대화 6~8턴 및 샘플 기억 주입
- **Day 2 (Next.js 모바일 화면 + 시연 리허설)**
  1. `layout.tsx` 모바일 프레임 + 하단 5탭 구성
  2. 온보딩 → 페르소나 생성(3-B 테스트 포함) → 채팅 → 인사이트 → 마이(기억 삭제) 화면 연결
  3. E2E 리허설 2회: `성격 분석 → 아빠/친구 생성 → 동일 고민으로 1-A 일관성 비교 → 기억 삭제 → 4-D 리포트`
