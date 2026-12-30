# PERSONA — 나의 성격으로 만드는 관계형 AI 캐릭터 플랫폼 (2일 압축 데모)

[AGENTS.md](./agents.md) 지침서에 따라 구축한 **Next.js 모바일 웹 + FastAPI 단일 백엔드** End-to-End 데모(Vertical Slice)입니다.

## W1 확정 정책 반영

| 항목 | 정책 | 구현 방식 |
| --- | --- | --- |
| 성격 반영 | **1-A** | `Core Personality`와 고유 말투를 변형 없이 유지, 역할별 호칭·대화 도메인만 구분 |
| 타인 정보 | **2-A (+선택 확장)** | 기본은 관계 역할 템플릿 전용(`ROLE_ONLY`). 선택적으로 **화자 본인 구두 동의(`consent_audio`) 기반 맞춤 목소리 복제(`store=True`)**를 계정·페르소나 단위로 완전 격리 저장 및 즉시 삭제 가능 |
| 선제 연락 | **3-B** | 페르소나 화면의 **아침/저녁 인사 테스트 버튼**으로 최근 격리 기억 기반 메시지 즉시 생성 |
| 자기 이해 | **4-D** | 누적 대화(또는 시드 대화) 기반 **갈등·행동 패턴 리포트** 즉시 생성 (`is_clinical_diagnosis = false` 고정) |

## 디렉터리 구조

```text
persona/
  agents.md
  .env                          # LLM_API_KEY, DATABASE_URL
  .env.example
  backend/
    requirements.txt
    models.py                   # SQLAlchemy 5개 테이블 + create_all
    prompts.py                  # AI 4파트 프롬프트 + ROLE_TEMPLATES + 3-B 템플릿
    llm.py                      # google-genai SDK 래퍼 (gemini-3.5-flash-lite) + 위기 키워드 안전 필터
    voice.py                    # Gemini 3.8 TTS (gemini-3.8-flash-lite-tts) + 본인 동의 기반 계정별 음성 복제·삭제
    main.py                     # FastAPI 앱 + 핵심 API 5개 + 기억 CRUD + 음성 복제/삭제/TTS API + CORS
    seed.py                     # 발표용 가상 직장인('민수') 8턴 대화 및 격리 기억 시드
  web/
    src/app/
      layout.tsx                # max-w-md 모바일 프레임 + 하단 5탭
      page.tsx                  # 1. 홈 (페르소나 카드·최근 대화)
      onboarding/page.tsx       # 성격 6문항 → AI ① 프로필 확정
      personas/page.tsx         # 2. 페르소나 생성 + 3-B 아침/저녁 인사 테스트
      chat/[personaId]/page.tsx # 3. 채팅 (7계층 응답 + 1-A 비교 전환 + 안전 안내)
      insights/page.tsx         # 4. 4-D 갈등·행동 패턴 리포트 + 비진단 배너
      my/page.tsx               # 5. 기억 목록 확인·삭제 (격리 뷰 포함)
```

## 실행 방법

### 1. 환경 변수 설정 (`.env`)

`.env` 파일의 `LLM_API_KEY`에 Google Gemini API 키를 입력하면 단일 `google-genai` SDK로 실시간 LLM(`gemini-3.5-flash-lite`) + TTS(`gemini-3.8-flash-lite-tts`) + 본인 동의 기반 음성 복제(`gemini-3.8-flash-tts`, `POST /v1beta/voices` `store=True`)가 모두 동작합니다.  
키를 비워 둔 상태에서도 전체 플로우(성격 분석, 1-A 대화 비교, 기억 격리, 3-B 선제 인사, 4-D 리포트, 맞춤 목소리 등록·격리·재생·삭제)를 데모 폴백 모드로 즉시 시연할 수 있습니다.

### 2. 백엔드 실행 (FastAPI + SQLite)

```powershell
# 가상환경 생성 및 패키지 설치 (최초 1회)
uv venv backend\.venv --python 3.12
uv pip install --python backend\.venv\Scripts\python.exe -r backend\requirements.txt

# 발표용 시드 데이터 주입 (가상 직장인 '민수', 페르소나 3종, 8턴 대화, 격리 기억)
backend\.venv\Scripts\python.exe backend\seed.py

# API 서버 실행 (http://localhost:8000 / Swagger: http://localhost:8000/docs)
backend\.venv\Scripts\uvicorn.exe main:app --app-dir backend --reload --port 8000
```

### 3. 프론트엔드 실행 (Next.js 모바일 웹)

```powershell
cd web
npm install
npm run dev
```

브라우저에서 `http://localhost:3000`에 접속합니다.
