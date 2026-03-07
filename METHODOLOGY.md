# PhoneTrackpad 개발 방법론

Claude Code + 멀티 에이전트 오케스트레이션을 활용한 풀스택 앱 개발 경험 정리.

---

## 1. 프로젝트 구조 설계 원칙

### 모노레포 단일 저장소
```
project2/
├── relay-server/   # Node.js WebSocket 서버
├── pwa-client/     # 모바일 PWA
├── electron-app/   # Windows 데스크탑 앱
└── assets/         # 공통 에셋 (icon.png)
```

- 모듈 간 경계를 디렉토리로 명확히 분리
- 공통 에셋은 루트에 두고 각 모듈에서 참조
- Dockerfile, fly.toml은 루트에 배치해 배포 컨텍스트를 넓게 가져감

---

## 2. CLAUDE.md 기반 AI 지시 체계

### 핵심 아이디어
모든 AI 작업 지시를 `CLAUDE.md` 한 파일에 집중시킨다.

```
CLAUDE.md 구성 요소:
- 프로젝트 요약 (1문장)
- 디렉토리 구조
- 기술 스택 표
- 구현 순서 (페이즈별, 엄격한 순서 명시)
- 코딩 규칙 (General / Security / 모듈별)
- WebSocket 메시지 스키마
- 환경변수 목록
- Rate Limit 표
- 테스트 커버리지 목표
- Definition of Done 체크리스트
```

### 효과
- AI가 맥락을 잃어도 CLAUDE.md를 읽으면 즉시 복구
- "Non-negotiable" 보안 규칙을 명문화해 AI가 임의로 우회 못하게 강제
- Definition of Done으로 완료 기준을 수치화

---

## 3. 멀티 에이전트 오케스트레이션

### 에이전트 구성
| 에이전트 | 역할 | 작업 범위 |
|---------|------|---------|
| `orchestrator` | 계획 수립, 순서 결정, 결과 검증 | 전체 |
| `relay-server` | WebSocket 서버 구현 | relay-server/ 전용 |
| `pwa-client` | 모바일 PWA 구현 | pwa-client/ 전용 |
| `electron-app` | 데스크탑 앱 구현 | electron-app/ 전용 |
| `tester` | 테스트 실행 및 결과 보고 | __tests__/ 전용, 기능 코드 수정 금지 |

### 실행 순서
```
[순차] orchestrator → 계획
[순차] relay-server → 구현
[순차] tester → 테스트 (PASS 필수)
[병렬] pwa-client + electron-app → 동시 구현
[순차] tester → E2E 테스트
[순차] orchestrator → 최종 보고
```

### 핵심 규칙
- 에이전트는 자기 디렉토리만 수정
- tester는 버그를 발견해도 코드를 고치지 않고 보고만 함
- 테스트 실패 시 다음 단계로 진행 금지

---

## 4. 페이즈 기반 개발

### Phase 1 — 핵심 기능
1. relay-server: WebSocket 서버 + 세션 관리
2. relay-server: 메시지 검증 + Rate Limiting + 감사 로그
3. pwa-client: 터치패드 UI + WebSocket 전송
4. electron-app: 릴레이 연결 + 마우스 제어
5. electron-app: QR 생성 + 시스템 트레이
6. integration: 전체 플로우 테스트

### Phase 2 — 보안/UX 강화
1. 앱 비밀번호 (bcrypt 해싱)
2. 신뢰 기기 등록 (팝업 승인)
3. 기기 핑거프린트 (브라우저 신호 해싱)
4. 레인보우 커서 (Win32 FFI)

### 교훈
- Phase 1을 완전히 검증한 후 Phase 2 진입
- 각 페이즈마다 Definition of Done 체크리스트 충족 필수

---

## 5. 보안 설계 원칙

실제 적용한 보안 패턴들:

| 원칙 | 구현 |
|-----|-----|
| 환경변수로 시크릿 관리 | `SESSION_SECRET`, `ALLOWED_ORIGINS` |
| 메시지 화이트리스트 | `ALLOWED_TYPES` Set으로 허용 타입만 통과 |
| CORS 화이트리스트 | 와일드카드(`*`) 절대 금지 |
| Rate Limiting | 세션 생성 10req/min, WS 120msg/sec |
| 스택 트레이스 노출 금지 | 에러 응답에 코드만 반환 |
| 컨테이너 비루트 실행 | `USER node` in Dockerfile |
| IP/세션 ID 마스킹 | 로그에 마지막 옥텟, 앞 4자리만 기록 |
| innerHTML 금지 | textContent 또는 DOM API만 사용 |

---

## 6. 로컬 테스트 환경 구성

### URL 분리 전략
로컬 개발 시 PC와 폰의 접속 URL이 달라서 분리가 필요했음:

```
RELAY_URL=ws://localhost:8080      # PC → 릴레이 서버 (직접 연결)
QR_BASE_URL=https://xxx.loca.lt   # 폰 → 릴레이 서버 (터널 경유)
```

- `RELAY_URL`: PC 앱이 WebSocket 연결 + API 호출에 사용
- `QR_BASE_URL`: QR 코드에 인코딩되는 폰용 공개 URL

### 터널링
- ngrok 없을 때 → localtunnel(`npx localtunnel`) 대체 사용
- localtunnel bypass 페이지 → `Bypass-Tunnel-Reminder: true` 헤더로 우회

---

## 7. npm 패키지 검증

### 실제 발생한 문제
```
@nut-tree/nut-js → npm에 존재하지 않음 (404)
→ @nut-tree-fork/nut-js@^4.2.6 로 교체
```

### 교훈
- 새 패키지 추가 전 `npm info <package>` 로 존재 여부 확인
- `npm audit` 으로 취약점 사전 점검
- 존재하지 않는 npm 패키지는 fork 이름으로 검색

---

## 8. Windows 네이티브 연동

### FFI 라이브러리 선택
| 라이브러리 | 특징 | 결정 |
|-----------|------|------|
| `node-ffi-napi` | native 컴파일 필요 (node-gyp) | 탈락 |
| `koffi` | 순수 JS FFI, 컴파일 불필요 | 채택 |

### Win32 커서 교체
```javascript
// SetSystemCursor로 시스템 커서 교체
// 교체 전 핸들 저장 → 앱 종료/오류 시 반드시 복원
process.on('uncaughtException', restoreDefaultCursor);
```

### .ani 파일 생성
- npm에 ani-cursor 패키지 없음 → 순수 Node.js로 RIFF ACON 포맷 직접 구현
- 12프레임 × 60ms = 레인보우 애니메이션

---

## 9. 배포 파이프라인

### 구성
```
monorepo root
├── Dockerfile          # relay-server + pwa-client 같이 빌드
└── fly.toml            # Fly.io 설정 (app=phonetrackpad, region=nrt)
```

### Dockerfile 설계
```dockerfile
WORKDIR /app
COPY relay-server/package*.json ./relay-server/
RUN cd relay-server && npm ci --only=production
COPY relay-server/src/ ./relay-server/src/
COPY pwa-client/ ./pwa-client/        # 정적 파일도 같이 서빙
WORKDIR /app/relay-server
```

- relay-server Express에서 pwa-client 정적 파일 서빙 → 같은 도메인
- 같은 도메인이므로 WebSocket URL이 자동으로 맞음 (location.host 사용)

### 배포 명령
```bash
fly apps create <appname>
fly secrets set SESSION_SECRET=$(openssl rand -hex 32)
fly deploy
```

---

## 10. electron-builder 빌드 이슈 (Windows)

### 문제
Windows Developer Mode가 꺼져 있으면 electron-builder가 winCodeSign 압축 해제 중 심볼릭 링크 생성 실패 → 빌드 중단

### 해결
winCodeSign을 수동으로 추출해서 캐시에 배치:
```bash
# 7zip으로 심볼릭 링크 오류 무시하고 추출
7za.exe x winCodeSign-2.6.0.7z -o<cache_dir>/winCodeSign-2.6.0 -y
# 심볼릭 링크 2개(darwin용 dylib)만 실패 → Windows 빌드엔 불필요
```

캐시 경로: `%LOCALAPPDATA%\electron-builder\Cache\winCodeSign\winCodeSign-2.6.0`

### 빌드 결과
```
electron-app/dist/PhoneTrackpad Setup 1.0.0.exe  (88MB, NSIS 인스톨러)
```

---

## 11. 버그 디버깅 사례

### relay.js 재연결 루프 버그

**증상**: QR 갱신(New QR) 클릭 시 이전 세션 ID로 계속 404 재연결

**원인**: 클로저 캡처 + 경쟁 조건
```javascript
// disconnect() → isDisconnecting = true → ws.close()
// connect(newId) → isDisconnecting = false  ← 즉시 리셋
// 구 ws close 이벤트 발생 → isDisconnecting이 false → 구 세션으로 재연결!
```

**해결**: ws 인스턴스 동일성 검사
```javascript
// connectWS() 내부에서 localWs 변수로 인스턴스 캡처
localWs.on('close', () => {
  // localWs가 현재 활성 ws와 같을 때만 재연결
  if (localWs === ws && !isDisconnecting) {
    scheduleReconnect(sessionId);
  }
});
```

---

## 핵심 교훈 요약

1. **CLAUDE.md가 전부다** — AI 지시는 코드가 아닌 문서로 관리
2. **에이전트 경계를 지켜라** — 디렉토리 단위 격리가 충돌 방지
3. **tester는 절대 코드를 고치지 않는다** — 역할 분리가 품질 보장
4. **테스트 게이트를 건너뛰지 마라** — Phase 1 테스트 없으면 Phase 2도 없음
5. **로컬과 배포 환경의 URL을 분리하라** — `RELAY_URL` vs `QR_BASE_URL`
6. **npm 패키지를 믿지 마라** — 이름이 있어도 실제로 존재하는지 확인
7. **Windows FFI는 koffi** — node-gyp 없이 Win32 API 호출 가능
8. **같은 서버에서 PWA도 서빙하라** — 도메인 분리보다 동일 도메인이 CORS 걱정 없음
