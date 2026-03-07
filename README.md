<p align="center">
  <img src="assets/icon.png" alt="PhoneTrackpad Logo" width="120" />
</p>

<h1 align="center">📱 PhoneTrackpad</h1>

<p align="center">
  <strong>스마트폰을 PC의 무선 트랙패드로 전환하세요</strong><br/>
  QR 코드 한 번이면 끝 — 같은 Wi-Fi가 아니어도 동작합니다
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Node.js-20_LTS-339933?logo=nodedotjs&logoColor=white" alt="Node.js" />
  <img src="https://img.shields.io/badge/Electron-28-47848F?logo=electron&logoColor=white" alt="Electron" />
  <img src="https://img.shields.io/badge/WebSocket-wss://-010101?logo=websocket&logoColor=white" alt="WebSocket" />
  <img src="https://img.shields.io/badge/Deploy-Fly.io-8B5CF6?logo=flydotio&logoColor=white" alt="Fly.io" />
  <img src="https://img.shields.io/badge/License-MIT-blue" alt="MIT License" />
</p>

---

## 🎯 핵심 기능

| 기능 | 설명 |
|------|------|
| **📲 QR 즉시 연결** | PC에서 QR 코드 표시 → 폰으로 스캔 → 3초 내 연결 완료 |
| **🌐 네트워크 무관** | Wi-Fi, 모바일 데이터, 테더링 — 인터넷만 되면 어디서든 연결 |
| **🖱️ 커서 제어** | 터치 이동, 탭(클릭), 더블탭, 롱프레스(우클릭), 드래그 |
| **📜 스크롤 모드** | 토글 버튼으로 커서 ↔ 스크롤 모드 전환 |
| **🔒 보안 인증** | 앱 비밀번호 + 신뢰 기기 등록으로 이중 보안 |
| **📦 PWA** | 앱 스토어 설치 없이 브라우저에서 바로 사용 |

---

## 🏗️ 시스템 아키텍처

```
┌─────────────────────┐              ┌─────────────────────┐
│  📱 스마트폰 (PWA)   │              │  💻 Windows PC       │
│                     │              │  (Electron App)      │
│  터치 이벤트 캡처    │              │  nut-js 마우스 제어   │
│  → JSON 직렬화      │              │  QR 코드 생성        │
│  → WebSocket 전송   │              │  시스템 트레이 상주   │
└────────┬────────────┘              └──────────┬──────────┘
         │                                      │
         │  wss://                      wss://   │
         ▼                                      ▼
    ┌────────────────────────────────────────────────┐
    │         ☁️ 클라우드 릴레이 서버                  │
    │         (Fly.io — Tokyo region)                │
    │                                                │
    │   세션 ID 기반 룸 매칭 · 메시지 중계 전용        │
    │   데이터 저장 없음 · 세션 종료 시 즉시 폐기      │
    └────────────────────────────────────────────────┘
```

> 💡 **왜 릴레이 서버인가?**  
> 폰과 PC가 서로 다른 네트워크에 있어도 동작해야 하므로 중간 릴레이가 필요합니다.  
> 릴레이 서버는 입력 이벤트만 중계하며, 어떤 데이터도 저장하지 않습니다.

---

## 📁 프로젝트 구조

```
PhoneTrackpad/
├── 📄 CLAUDE.md                  # AI 작업 지시서 (프로젝트의 심장)
├── 📄 PhoneTrackpad_PRD_v1.0.md  # 제품 요구사항 정의서
├── 📄 METHODOLOGY.md             # 개발 방법론 문서
├── 🐳 Dockerfile                 # 릴레이 서버 + PWA 컨테이너 빌드
├── ✈️ fly.toml                   # Fly.io 배포 설정
│
├── 🔌 relay-server/              # Node.js WebSocket 릴레이 서버
│   ├── src/
│   │   ├── index.js              # Express + WebSocket 진입점
│   │   ├── session.js            # 세션 생성/만료/룸 관리
│   │   ├── relay.js              # PC ↔ 폰 메시지 라우팅
│   │   ├── validate.js           # 메시지 스키마 화이트리스트 검증
│   │   └── logger.js             # 구조화 감사 로그
│   └── src/__tests__/            # Unit + Integration 테스트
│
├── 📱 pwa-client/                # 모바일 PWA 터치패드
│   ├── index.html                # 터치패드 UI
│   ├── app.js                    # 터치 이벤트 캡처 + WebSocket 전송
│   ├── ui.js                     # 상태 바 + 스크롤 토글
│   ├── haptic.js                 # 진동 피드백
│   └── manifest.json             # PWA 메타데이터
│
├── 💻 electron-app/              # Windows 데스크탑 클라이언트
│   ├── src/
│   │   ├── main.js               # Electron 메인 프로세스
│   │   ├── tray.js               # 시스템 트레이 아이콘 + 메뉴
│   │   ├── qr.js                 # QR 코드 생성 + 30초 카운트다운
│   │   ├── relay.js              # WebSocket 클라이언트 (릴레이 접속)
│   │   ├── mouse.js              # nut-js 마우스 제어
│   │   ├── auth.js               # 앱 비밀번호 (bcrypt)
│   │   ├── trust.js              # 신뢰 기기 등록
│   │   └── cursor.js             # 레인보우 커서 이펙트 (비활성)
│   └── src/__tests__/            # Unit + E2E 테스트
│
├── 🎨 assets/
│   └── icon.png                  # 앱 아이콘 원본
│
└── .claude/agents/               # AI 멀티 에이전트 정의
    ├── orchestrator.md
    ├── relay-server.md
    ├── pwa-client.md
    ├── electron-app.md
    └── tester.md
```

---

## ⚙️ 기술 스택

| 모듈 | 기술 | 용도 |
|------|------|------|
| **릴레이 서버** | Node.js 20 + `ws` + `express` | WebSocket 메시지 중계 서버 |
| **마우스 제어** | `@nut-tree-fork/nut-js` | Windows 네이티브 마우스 API |
| **PC 앱** | `electron@28` + `electron-builder` | 트레이 앱 + QR 팝업 + exe 빌드 |
| **QR 코드** | `qrcode` | 세션 URL → QR 이미지 인코딩 |
| **인증** | `bcrypt` | 앱 비밀번호 해싱 |
| **Rate Limit** | `express-rate-limit` | API + WebSocket 요청 제한 |
| **Win32 FFI** | `koffi` | 네이티브 컴파일 없이 Win32 API 호출 |
| **배포** | Fly.io (Tokyo `nrt`) | 클라우드 릴레이 서버 호스팅 |
| **CI/CD** | GitHub Actions | master push 시 자동 배포 |
| **테스트** | Jest + autocannon | Unit/Integration/E2E/Load 테스트 |

---

## 🚀 빠른 시작

### 사전 요구사항

- **Node.js** 20 LTS 이상
- **Windows** OS (nut-js 마우스 제어)
- **npm** 패키지 매니저

### 1. 릴레이 서버 (로컬 실행)

```bash
cd relay-server
npm install
npm start
# → http://localhost:8080 에서 서버 실행
```

### 2. Electron 앱 (PC 클라이언트)

```bash
cd electron-app
npm install

# 환경변수 설정
set RELAY_URL=ws://localhost:8080

# 실행
npm start
```

### 3. 폰에서 접속

PC에서 QR 코드가 표시되면 스마트폰으로 스캔하여 PWA에 접속합니다.

> 💡 같은 네트워크가 아닌 경우 `cloudflared tunnel --url http://localhost:8080` 으로 터널링

### Windows 설치 파일 빌드

```bash
cd electron-app
npm run build:win
# → dist/PhoneTrackpad Setup 1.0.0.exe (88MB, NSIS 인스톨러)
```

---

## ☁️ 클라우드 배포

릴레이 서버는 **Fly.io**에 배포되어 운영 중입니다.

```bash
# 최초 배포
fly apps create phonetrackpad
fly secrets set SESSION_SECRET=$(openssl rand -hex 32)
fly deploy

# 이후: GitHub master push 시 자동 배포 (GitHub Actions)
```

| 항목 | 값 |
|------|------|
| 앱 URL | `https://phonetrackpad.fly.dev` |
| 리전 | `nrt` (Tokyo) |
| 자동 배포 | `master` push 시 GitHub Actions |
| 트리거 경로 | `relay-server/**`, `pwa-client/**` |

---

## 🔒 보안 설계

PhoneTrackpad는 인터넷에 공개된 릴레이 서버를 사용하므로 프로덕션 수준의 보안을 적용했습니다.

### 핵심 보안 레이어

| 보안 항목 | 구현 방식 |
|-----------|----------|
| **전송 보안** | HTTPS/WSS 강제 + HSTS 헤더 |
| **인증** | UUID v4 세션 (122비트 엔트로피) + 30초 QR 만료 |
| **앱 비밀번호** | bcrypt 해싱, 앱 실행마다 입력 필수 |
| **신뢰 기기** | 브라우저 핑거프린트 + UUID 기반 기기 등록 |
| **메시지 검증** | 화이트리스트 기반 타입/필드 검증 |
| **CORS** | 허용 오리진 화이트리스트만 (와일드카드 금지) |
| **Rate Limit** | 세션 생성 10req/min, WebSocket 120msg/s |
| **컨테이너** | non-root 사용자(`USER node`) 실행 |
| **로그** | IP/세션 ID 마스킹 (개인정보 보호) |
| **CSP** | XSS 방지 Content-Security-Policy 적용 |

---

## 🧪 테스트

```bash
# 유닛 테스트
cd relay-server && npm run test:unit

# 통합 테스트
npm run test:integration

# 커버리지 리포트
npm run test:coverage

# E2E (로컬 전용 — 실제 마우스 움직임)
npm run test:e2e

# 보안 감사
npm audit --audit-level=high
```

### 커버리지 목표

| 모듈 | 최소 커버리지 |
|------|:-------:|
| `validate.js` | 100% |
| `session.js` | 90% |
| `relay.js` | 85% |
| `logger.js` | 90% |
| `mouse.js` | 70% |

---

## 📱 모바일 UI

```
┌─────────────────────────────┐
│  ● PhoneTrackpad  [연결됨]   │  ← 상태 바 (🟢/🟡/🔴)
├─────────────────────────────┤
│                             │
│                             │
│        터치패드 영역          │  ← 터치 입력 캔버스
│     (커서 이동 / 스크롤)      │
│                             │
├────────┬──────────┬─────────┤
│L-Click │  SCROLL  │R-Click  │  ← 버튼 영역
│        │  [OFF]   │         │     토글로 모드 전환
└────────┴──────────┴─────────┘
```

### 터치 제스처

| 제스처 | 동작 |
|--------|------|
| 1손가락 이동 | 커서 이동 (상대 delta) |
| 1손가락 탭 | 좌클릭 |
| 더블 탭 | 더블클릭 |
| 롱프레스 (0.5초) | 우클릭 |
| 스크롤 모드 ON + 스와이프 | 상하좌우 스크롤 |

---

## 🤖 AI 멀티 에이전트 개발 방법론

### 개발 방법론: Claude Code + 멀티 에이전트 오케스트레이션

이 프로젝트는 **Claude Code**의 멀티 에이전트 시스템을 활용하여 개발되었습니다. `.claude/agents/` 디렉토리에 5개의 전문 에이전트를 정의하고, **역할 기반 분업(Role-Based Division)** 과 **순차-병렬 하이브리드 실행(Sequential-Parallel Hybrid Execution)** 방식으로 프로젝트를 구축했습니다.

### 에이전트 구성

| 에이전트 | 모델 | 역할 | 작업 범위 |
|---------|------|------|----------|
| 🎯 **Orchestrator** | Claude Opus | 전체 계획 수립, 작업 순서 결정, 결과 검증 | 프로젝트 전체 |
| 🔌 **relay-server** | Claude Sonnet | WebSocket 서버 구현 전문 | `relay-server/` 전용 |
| 📱 **pwa-client** | Claude Sonnet | 모바일 PWA 터치패드 구현 전문 | `pwa-client/` 전용 |
| 💻 **electron-app** | Claude Sonnet | Windows 데스크탑 앱 구현 전문 | `electron-app/` 전용 |
| 🧪 **tester** | Claude Sonnet | 테스트 작성/실행 전문 — 기능 코드 수정 금지 | `__tests__/` 전용 |

### 에이전트 실행 흐름

```
[순차] 🎯 Orchestrator → CLAUDE.md + PRD 분석 → 작업 계획 수립
         ↓
[순차] 🔌 relay-server 에이전트 → WebSocket 서버 구현
         ↓
[순차] 🧪 tester 에이전트 → Unit + Integration 테스트 (PASS 필수)
         ↓
[병렬] 📱 pwa-client 에이전트   +   💻 electron-app 에이전트
       (모바일 PWA 구현)             (PC Electron 앱 구현)
         ↓
[순차] 🧪 tester 에이전트 → E2E 전체 플로우 테스트
         ↓
[순차] 🎯 Orchestrator → 최종 보고서 작성
```

### 핵심 원칙

1. **CLAUDE.md가 모든 지시의 원천**  
   AI가 맥락을 잃어도 `CLAUDE.md`를 읽으면 즉시 복구 가능하도록 프로젝트의 모든 정보를 한 파일에 집중

2. **에이전트 경계 엄격 분리**  
   각 에이전트는 자기 디렉토리만 수정 가능 — 디렉토리 단위 격리로 충돌 방지

3. **Tester는 절대 기능 코드를 수정하지 않음**  
   버그 발견 시 보고만 수행 → 역할 분리가 코드 품질을 보장

4. **테스트 게이트**  
   테스트 실패 시 다음 단계로 진행 불가 — Phase 1 테스트 없이 Phase 2 진입 금지

5. **Phase 기반 점진적 개발**  
   Phase 1(핵심 기능) → Phase 2(보안/UX 강화) 순서로 체계적 구현

### CLAUDE.md 기반 AI 지시 체계

```
CLAUDE.md 구성 요소:
├── 프로젝트 요약 (1문장 정의)
├── 디렉토리 구조 (파일별 역할 명시)
├── 기술 스택 표 (패키지명 + 주의사항)
├── 구현 순서 (페이즈별, 엄격한 순서)
├── 코딩 규칙 (General / Security / 모듈별)
├── WebSocket 메시지 스키마 (허용 타입 화이트리스트)
├── 환경변수 목록
├── Rate Limit 표
├── 테스트 커버리지 목표
└── Definition of Done 체크리스트
```

> 📖 자세한 개발 방법론은 [`METHODOLOGY.md`](./METHODOLOGY.md)를 참고하세요.

---

## 📅 개발 로드맵

### ✅ Phase 1 — 핵심 기능 (완료)
- [x] 클라우드 릴레이 서버 (WebSocket + 세션 관리)
- [x] 메시지 검증 + Rate Limiting + 감사 로그
- [x] 모바일 PWA 터치패드 UI
- [x] Electron 앱 (QR 생성 + 시스템 트레이 + 마우스 제어)
- [x] Fly.io 배포 + GitHub Actions CI/CD

### ✅ Phase 2 — 보안/UX 강화 (완료)
- [x] 앱 비밀번호 (bcrypt 해싱)
- [x] 신뢰 기기 등록 (팝업 승인 방식)
- [x] 기기 핑거프린트 (브라우저 신호 해싱)
- [x] 레인보우 커서 이펙트 (Win32 FFI) — 현재 비활성

### 🔮 Phase 3 — 고도화 (예정)
- [ ] 드래그 앤 드롭 지원
- [ ] 3손가락 제스처 → 단축키 커스터마이징
- [ ] 다중 모니터 지원
- [ ] 가상 키보드 입력
- [ ] 로컬 우선 모드 (같은 네트워크 시 직접 연결)

---

## 📄 라이선스

이 프로젝트는 [MIT License](LICENSE) 하에 배포됩니다.

---

## ⏱️ 개발 소요 시간

| 항목 | 내용 |
|------|------|
| **개발 도구** | [Claude Code](https://claude.ai) (Anthropic) |
| **사용 모델** | Claude Opus 4.5 (Orchestrator) + Claude Sonnet 4.5 (전문 에이전트) |
| **개발 기간** | 2026년 3월 6일 ~ 3월 7일 **(약 2일)** |
| **개발 방식** | AI 멀티 에이전트 오케스트레이션 (5개 전문 에이전트 협업) |
| **작업 내역** | Phase 1 전체 구현 + Phase 2 보안/UX 강화 + Fly.io 배포 + CI/CD 파이프라인 + 테스트 + 버그 수정 |

> 🤖 이 프로젝트는 Claude Code의 멀티 에이전트 시스템을 활용하여 약 **2일** 만에 기획(PRD)부터 구현, 테스트, 클라우드 배포까지 전 과정을 완료했습니다. `CLAUDE.md`에 프로젝트 명세를 정의하고 5개의 전문 에이전트가 역할을 분담하여 **순차-병렬 하이브리드 방식**으로 효율적으로 개발했습니다.
