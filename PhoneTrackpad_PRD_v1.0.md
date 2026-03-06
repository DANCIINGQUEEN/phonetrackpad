# PhoneTrackpad PRD v1.2
> 스마트폰을 PC 마우스 패드로 | Windows + Android/iOS | 클라우드 릴레이 WebSocket

**버전**: v1.2 | **작성일**: 2026년 3월 | **상태**: Phase 1 — Prototype

---

## 목차

1. [제품 개요](#1-제품-개요)
2. [문제 정의 및 기회](#2-문제-정의-및-기회)
3. [시스템 아키텍처](#3-시스템-아키텍처)
4. [통신 프로토콜 설계](#4-통신-프로토콜-설계)
5. [기능 요구사항](#5-기능-요구사항)
6. [UX / UI 설계](#6-ux--ui-설계)
7. [개발 로드맵](#7-개발-로드맵)
8. [보안 설계](#8-보안-설계)
9. [기술적 제약사항](#9-기술적-제약사항)
10. [성공 지표](#10-성공-지표)
11. [미결 사항](#11-미결-사항)

---

## 1. 제품 개요

PhoneTrackpad는 스마트폰을 PC/태블릿의 **무선 터치패드로 전환**하는 클라우드 릴레이 기반 입력 제어 앱이다. 별도 하드웨어 없이 QR 코드 스캔 한 번으로 연결하며, 폰과 PC가 **같은 네트워크에 있을 필요가 없다** — Wi-Fi, 모바일 데이터 어떤 환경에서도 동작한다.

### 핵심 가치 제안

| # | 가치 | 설명 |
|---|------|------|
| 1 | **설치 즉시 사용** | QR 스캔으로 3초 연결, 앱 스토어 설치 불필요 (PWA) |
| 2 | **네트워크 무관** | Wi-Fi / 모바일 데이터 / 테더링 — 인터넷만 되면 연결 가능 |
| 3 | **직관적 스크롤** | 하단 토글 버튼으로 커서 모드 ↔ 스크롤 모드 전환 |
| 4 | **크로스 플랫폼** | Windows PC 서버 + iOS / Android 클라이언트 |

---

## 2. 문제 정의 및 기회

### 2.1 현재 상황의 문제점

- 프레젠테이션 도중 마우스/트랙패드가 거리상 조작 불편
- 태블릿·스탠딩 데스크 환경에서 마우스를 쥐기 어려운 상황 반복
- 기존 솔루션(Bluetooth 마우스, Logitech Flow 등)은 추가 장비 구매 필요
- Unified Remote 등 기존 앱은 세팅 복잡도가 높고 유료 장벽 존재

### 2.2 목표 사용자

| 페르소나 | 상황 | 기대 효과 |
|----------|------|-----------|
| 재택 근무자 | 모니터 앞 태블릿 거치, 마우스 자리 부족 | 폰으로 커서 조작, 책상 정리 |
| 발표자 / 강사 | 프로젝터 앞 이동 중 슬라이드 제어 | 리모컨 대체, 커서 포인팅 |
| 개발자 / 빌더 | 멀티 모니터 간 입력 전환 | 추가 입력 기기 없이 간편 전환 |
| 게이머 | 스트리밍 PC 원격 제어 | 소파에서 메뉴 탐색 |

---

## 3. 시스템 아키텍처

### 3.1 전체 구성도

```
[스마트폰 — PWA Client]                 [Windows PC — Electron App]
     터치 이벤트 캡처                        nut-js 마우스 제어
     → JSON 직렬화                           WebSocket 클라이언트
     → WebSocket 전송                        + QR 코드 생성
            ↕                                      ↕
     [ 클라우드 릴레이 서버 ]  ←────────────────────┘
       wss://relay.phonetrackpad.io
       세션 ID 기반 룸 매칭
       PC ↔ 폰 메시지 중계
```

> **왜 릴레이 서버인가?**  
> 폰과 PC가 서로 다른 네트워크(사무실 Wi-Fi + 모바일 데이터, 테더링 등)에 있어도 동작해야 하므로 중간 릴레이가 필요하다. 릴레이 서버는 입력 이벤트만 중계하며 세션 종료 시 데이터를 보관하지 않는다.

### 3.2 기술 스택

| 레이어 | 기술 | 선택 이유 |
|--------|------|-----------|
| **릴레이 서버** | Node.js + `ws` (클라우드 배포) | 네트워크 무관 중계, Fly.io / Railway 배포 |
| PC 클라이언트 | Node.js + `ws` (WebSocket 클라이언트) | 릴레이 서버에 접속하는 수신 측 |
| 마우스 제어 | `@nut-tree/nut-js` | Windows 네이티브 마우스/키보드 API |
| PC UI / 패키징 | Electron | 트레이 앱, QR 표시, 단일 exe 배포 |
| QR 생성 | `qrcode` npm | 세션 ID가 포함된 URL을 QR 이미지로 인코딩 |
| 모바일 클라이언트 | PWA (Vanilla JS) | 앱 설치 없이 브라우저 즉시 실행 |
| 통신 프로토콜 | WebSocket + JSON (wss://) | 낮은 레이턴시, TLS 암호화 |

### 3.3 레이턴시 목표

| 구간 | 로컬 Wi-Fi 예상 | 모바일 데이터 예상 | 비고 |
|------|----------------|------------------|------|
| 터치 캡처 → 전송 | < 5 ms | < 5 ms | requestAnimationFrame 동기화 |
| 폰 → 릴레이 서버 | < 20 ms | < 60 ms | LTE/5G 기준 |
| 릴레이 → PC | < 20 ms | < 60 ms | 서버 지역 최적화 |
| nut-js 마우스 실행 | < 5 ms | < 5 ms | 네이티브 Win32 API |
| **총 체감 딜레이** | **< 50 ms** | **< 130 ms** | Wi-Fi 환경 권장 |

> 릴레이 경유로 로컬 직접 연결 대비 레이턴시가 증가하나, 같은 Wi-Fi 환경에서는 충분히 쾌적하게 사용 가능하다. 향후 **로컬 우선(local-first) 모드**를 추가해 같은 네트워크 감지 시 직접 연결로 fallback하는 방안을 검토한다.

---

## 4. 통신 프로토콜 설계

### 4.1 메시지 스키마

```json
// 커서 이동 (상대 좌표)
{ "type": "move",     "dx": 12.5,  "dy": -3.2 }

// 탭 → 좌클릭
{ "type": "click",    "button": "left" }

// 롱프레스 → 우클릭
{ "type": "click",    "button": "right" }

// 더블 탭
{ "type": "dblclick" }

// 두 손가락 스와이프 → 스크롤
{ "type": "scroll",   "dx": 0,     "dy": -80 }

// 드래그
{ "type": "dragstart" }
{ "type": "dragend" }

// 연결 유지
{ "type": "ping" }  ←→  { "type": "pong" }
```

### 4.2 연결 플로우

1. PC 앱 실행 → 릴레이 서버에 접속, **세션 ID 발급** (UUID v4)
2. QR 코드 생성 + **30초 카운트다운 시작** (PC 화면에 타이머 표시)
3. 30초 초과 → QR 만료, PC에 "새 QR" 버튼 표시 → 클릭 시 새 UUID 재발급
4. 폰으로 QR 스캔 (30초 이내) → 브라우저에서 PWA 로드
5. 릴레이 서버가 세션 유효기간 검증 → 만료 시 즉시 거부 (폰에 만료 안내)
6. 검증 통과 → PC ↔ 폰 룸 매칭 완료
7. 연결 성공 시 폰 진동 피드백 + PC 트레이 알림
8. 3초 ping/pong heartbeat → 끊김 시 자동 재연결
9. 세션은 PC 앱 종료 시 만료, 재실행 시 새 QR 발급

---

## 5. 기능 요구사항

### 5.1 터치 입력 모드

터치패드는 **두 가지 모드**로 동작한다. 하단 토글 버튼으로 전환한다.

#### 커서 모드 (기본, 토글 OFF)

| 터치 제스처 | 동작 | 우선순위 | 구현 복잡도 |
|------------|------|---------|------------|
| 1손가락 이동 | 커서 이동 (상대 delta) | P0 — 필수 | 낮음 |
| 1손가락 탭 | 좌클릭 | P0 — 필수 | 낮음 |
| 1손가락 더블탭 | 더블클릭 | P0 — 필수 | 낮음 |
| 1손가락 롱프레스 | 우클릭 | P0 — 필수 | 낮음 |
| 1손가락 롱프레스 + 드래그 | 드래그 앤 드롭 | P1 — 권장 | 높음 |
| 2손가락 핀치 | Ctrl + 휠 (확대/축소) | P2 — 선택 | 높음 |
| 3손가락 스와이프 | 단축키 (Win+Tab 등) | P2 — 선택 | 높음 |

#### 스크롤 모드 (토글 ON)

| 터치 제스처 | 동작 | 우선순위 | 구현 복잡도 |
|------------|------|---------|------------|
| 스와이프 상/하 | 수직 스크롤 | P0 — 필수 | 낮음 |
| 스와이프 좌/우 | 수평 스크롤 | P0 — 필수 | 낮음 |
| 탭 | 좌클릭 (스크롤 중에도 클릭 유지) | P1 — 권장 | 낮음 |

> 스크롤 모드에서는 **스와이프 속도에 비례**하여 스크롤 delta를 계산한다. 빠르게 쓸수록 더 많이 스크롤된다.

### 5.2 PC 앱 (Electron) 요구사항

- **시스템 트레이 상주** — 백그라운드 실행, 아이콘으로 상태 표시
- **QR 팝업 창** — 연결 IP:PORT QR 코드 항상 접근 가능
- **감도 슬라이더** — 커서 속도 0.5× ~ 3.0× 조절
- **포트 설정** — 기본 9876, 충돌 시 변경 가능
- Windows 시작 시 자동 실행 옵션
- 연결 클라이언트 수 표시

### 5.3 모바일 PWA 요구사항

- 전체 화면 터치패드 영역 (화면의 70%)
- 하단 3버튼 영역: **L-Click | 스크롤 토글 | R-Click**
- 스크롤 토글 ON 시 버튼 색상 변경 + 햅틱 피드백으로 모드 전환 인지
- 연결 상태 표시 바 (연결됨 / 재연결 중 / 오프라인)
- 연결 성공/실패 진동 햅틱 피드백
- 화면 꺼짐 방지 (WakeLock API)
- 다크 모드 자동 대응

---

## 6. UX / UI 설계

### 6.1 모바일 화면 구성

```
┌─────────────────────────────┐
│  ● PhoneTrackpad  [연결됨]  │  ← 상태 바 (10%)
├─────────────────────────────┤
│                             │
│                             │
│      터치패드 영역           │  ← 메인 터치 캔버스 (70%)
│                             │     토글 OFF: 커서 이동/탭
│                             │     토글 ON : 스와이프 → 스크롤
│                             │
├────────┬──────────┬─────────┤
│L-Click │  SCROLL  │R-Click  │  ← 버튼 영역 (20%)
│        │  [ OFF ] │         │     가운데: 스크롤 모드 토글
└────────┴──────────┴─────────┘

※ 스크롤 토글 ON 상태:
├────────┬──────────┬─────────┤
│L-Click │  SCROLL  │R-Click  │
│        │  [ ON  ] │         │  ← 토글 버튼 강조색으로 변경
└────────┴──────────┴─────────┘
```

### 6.2 PC QR 화면 구성

```
┌──────────────────────────────────┐
│  PhoneTrackpad                   │
│                                  │
│        [QR Code 이미지]           │
│                                  │
│  세션: a3f9-bc12-...             │  ← 로컬 IP 대신 세션 ID 표시
│  연결된 기기: 0 / 최대 2대        │
│                                  │
│  [감도: ──●────────] 1.5×        │
│  [새 QR]  [최소화]   [종료]       │
└──────────────────────────────────┘
```

---

## 7. 개발 로드맵

### Phase 1 — 프로토타입 (1~2주)

> 목표: 동작하는 MVP

- [ ] 클라우드 릴레이 서버 구축 (Node.js + ws, Fly.io 배포)
- [ ] 세션 ID 기반 룸 매칭 로직
- [ ] PC 클라이언트 → 릴레이 서버 연결 + nut-js 마우스 제어
- [ ] 모바일 PWA 터치 이벤트 캡처 및 전송
- [ ] 1손가락 커서 이동 + 탭 클릭
- [ ] 하단 스크롤 토글 버튼 + 스와이프 스크롤 모드
- [ ] QR 코드 생성 (세션 URL 인코딩)

### Phase 2 — PC 앱화 (2~3주)

> 목표: 실사용 가능한 완성도

- [ ] Electron 패키징 (트레이 앱)
- [ ] 세션 ID QR 팝업 창 + 30초 카운트다운 UI
- [ ] 연결 상태 모니터링 (ping/pong)
- [ ] 감도 설정 UI
- [ ] Windows 자동 시작 등록
- [ ] exe 인스톨러 (electron-builder)
- [ ] **앱 전용 비밀번호** — 앱 실행 시 비밀번호 입력, PC 소유자 인증
- [ ] **신뢰 기기 등록** — 최초 연결 시 PC 팝업 승인 → 이후 자동 연결
- [ ] **로컬 우선 모드** — 같은 네트워크 감지 시 직접 연결로 자동 전환
- [ ] **🌈 무지개 커서 이펙트** — 폰 연결 시 마리오카트 슈퍼스타처럼 커서에 무지개 글로우 애니메이션 적용

### Phase 3 — 고도화 (이후)

> 목표: 완성형 제품

- [ ] 드래그 앤 드롭 지원
- [ ] 3손가락 제스처 → 단축키 커스터마이징
- [ ] 다중 모니터 지원
- [ ] 키보드 입력 기능 (가상 키패드)
- [ ] 2손가락 핀치 → 확대/축소
- [ ] iOS Safari 최적화 / Android TWA 패키징
- [ ] 보안 강화 (PIN 코드 인증)

---

## 8. 보안 설계

> 릴레이 서버는 인터넷에 공개된 엔드포인트이므로, 단순 입력 중계 앱이라도 프로덕션 수준의 보안이 필요하다.

---

### 8.1 전송 계층 보안 — HTTPS / HSTS / 보안 헤더

모든 통신은 TLS 위에서만 동작한다.

```
HTTP  →  301 Redirect  →  HTTPS (wss://)
```

**적용 헤더:**

| 헤더 | 값 | 목적 |
|------|----|------|
| `Strict-Transport-Security` | `max-age=31536000; includeSubDomains` | HSTS — HTTP 다운그레이드 방지 |
| `X-Content-Type-Options` | `nosniff` | MIME 스니핑 방지 |
| `X-Frame-Options` | `DENY` | 클릭재킹 방지 |
| `Referrer-Policy` | `no-referrer` | 세션 ID URL 유출 방지 |
| `Permissions-Policy` | `camera=(), microphone=()` | 불필요한 브라우저 권한 차단 |

---

### 8.2 콘텐츠 보안 정책 — XSS + CSP

PWA 클라이언트에 CSP 헤더를 적용해 인라인 스크립트 및 외부 리소스 주입을 차단한다.

```
Content-Security-Policy:
  default-src 'self';
  connect-src 'self' wss://relay.phonetrackpad.io;
  script-src 'self';
  style-src 'self';
  img-src 'self' data:;
  frame-ancestors 'none'
```

추가로 모든 사용자 입력(세션 ID, PIN 등)은 서버 측에서 **화이트리스트 기반 검증**을 수행한다.

---

### 8.3 CORS / Preflight

릴레이 서버의 HTTP 엔드포인트(헬스체크, 세션 발급)에 CORS를 명시적으로 제한한다.

```javascript
// 허용 오리진 화이트리스트
const ALLOWED_ORIGINS = [
  'https://relay.phonetrackpad.io',
  'https://phonetrackpad.io'
];

// Preflight OPTIONS 요청 처리
app.options('*', cors({ origin: ALLOWED_ORIGINS }));
```

- `Access-Control-Allow-Origin`: 와일드카드(`*`) 절대 금지
- WebSocket 업그레이드 요청의 `Origin` 헤더도 서버 측에서 검증

---

### 8.4 CSRF 방어

WebSocket 기반 통신이 메인이라 전통적 CSRF 위험은 낮으나, 세션 발급 REST 엔드포인트에 적용한다.

- 세션 발급은 **PC Electron 앱에서만** 요청 가능 (User-Agent + Origin 이중 검증)
- 추후 웹 대시보드 추가 시 `SameSite=Strict` 쿠키 + CSRF 토큰 적용

---

### 8.5 인증 / 인가 — AuthN / AuthZ

**Phase 1:**
- 세션 ID: UUID v4 (122비트 엔트로피) → 무차별 대입 추측 불가
- **QR 유효기간 30초** → 만료 후 해당 UUID 즉시 폐기, 훔쳐봐도 무의미
- PC가 세션 생성, 폰은 30초 이내 QR 스캔으로만 참여 가능
- 세션 당 최대 연결 2개 (PC 1 + 폰 1), 초과 접속 즉시 거부

```javascript
// 서버 측 유효기간 검증
const SESSION_TTL_MS = 30 * 1000; // 30초

function isQRValid(session) {
  return Date.now() - session.createdAt < SESSION_TTL_MS;
}
// 만료된 세션으로 접속 시 → 4401 Expired 코드로 거부
// 폰 브라우저에 "QR이 만료됐습니다. PC에서 새 QR을 생성해주세요." 표시
```

**Phase 2+:**

레이어 1 — **앱 전용 비밀번호** (PC 소유자 인증)
```
최초 설치 시: 비밀번호 설정 (8자 이상)
앱 실행마다: 비밀번호 입력 → 통과해야 QR 생성 가능
→ PC 앞 침입자, 원격 접속 공격자 차단
```

레이어 2 — **신뢰 기기 등록** (폰 소유자 인증)
```
[최초 연결 시]
폰 QR 스캔 → 연결 시도
      ↓
PC 화면 팝업:
"새 기기가 연결을 요청했습니다
 iPhone 16 Pro · 핑거프린트 a1b2****
 [신뢰 기기로 등록]  [이번만 허용]  [거부]"
      ↓
"신뢰 기기로 등록" 선택 → 핑거프린트 config.json에 저장

[이후 연결 시]
등록된 폰 → 팝업 없이 자동 연결 ✅
미등록 폰 → 팝업 표시, PC 승인 필요 ⚠️
```

폰 식별 방식 — 브라우저 핑거프린트 + localStorage UUID 조합:
```javascript
const fingerprint = hash([
  navigator.userAgent,
  navigator.language,
  screen.width + 'x' + screen.height,
  navigator.hardwareConcurrency,
  Intl.DateTimeFormat().resolvedOptions().timeZone
]);
const deviceId = localStorage.getItem('pt_device_id') || uuid();
localStorage.setItem('pt_device_id', deviceId);

// 서버로 전송: { fingerprint, deviceId }
// PC 앱에서 두 값 모두 일치해야 신뢰 기기로 인정
```

- 신뢰 기기 등록 해제: PC 앱 설정에서 기기 목록 관리
- 신뢰 기기라도 QR 30초 제한은 동일하게 적용
- PIN: 6자리 숫자, bcrypt 해싱 저장 (메모리), 오류 5회 → 세션 폐기

---

### 8.6 RBAC / 테넌트 격리

현재 단일 사용자 구조이나 확장을 고려해 세션 단위 격리를 설계한다.

```
세션 A: PC_A ↔ Phone_A  (완전 격리)
세션 B: PC_B ↔ Phone_B  (완전 격리)
```

- 릴레이 서버는 세션 ID가 다른 클라이언트 간 메시지를 **절대 라우팅하지 않는다**
- 각 세션은 독립된 메모리 룸으로 관리, 다른 세션 데이터 접근 불가
- 향후 멀티유저 확장 시 RBAC 도입: `owner(PC)` / `controller(폰)` 역할 분리

---

### 8.7 최소 권한 원칙

**릴레이 서버:**
- 마우스 이벤트 JSON 메시지 중계만 수행
- DB 없음, 파일시스템 접근 없음, 외부 API 호출 없음
- Fly.io 컨테이너: non-root 사용자로 실행

**Electron 앱 (PC):**
- nut-js 마우스 제어 권한만 요청
- 파일 시스템: 설정 파일(`config.json`) 한 경로만 접근
- 네트워크: 릴레이 서버 도메인 화이트리스트 연결만 허용

**PWA (폰):**
- 요청 권한: 진동(Vibration API), 화면 켜짐(WakeLock) 만
- 카메라/마이크/위치 권한 요청 없음

---

### 8.8 입력 검증 — Validation / Injection 방어

릴레이 서버는 DB가 없으므로 SQLi 위험은 없으나, WebSocket 메시지 자체를 검증한다.

```javascript
// 수신 메시지 화이트리스트 검증
const ALLOWED_TYPES = ['move', 'click', 'dblclick', 'scroll', 'dragstart', 'dragend', 'ping'];

function validateMessage(msg) {
  if (!ALLOWED_TYPES.includes(msg.type)) throw new Error('Invalid type');
  if (msg.type === 'move') {
    if (typeof msg.dx !== 'number' || typeof msg.dy !== 'number') throw new Error('Invalid delta');
    if (Math.abs(msg.dx) > 500 || Math.abs(msg.dy) > 500) throw new Error('Delta out of range'); // 비정상 점프 방지
  }
  if (msg.type === 'click') {
    if (!['left', 'right'].includes(msg.button)) throw new Error('Invalid button');
  }
}
```

- 검증 실패 메시지: 즉시 드롭, 해당 클라이언트에 경고
- 3회 연속 검증 실패 → 세션에서 강제 퇴출

---

### 8.9 Rate Limiting / DDoS / Brute Force 방어

**레이어별 방어:**

| 레이어 | 방어 수단 | 설정값 |
|--------|----------|--------|
| Fly.io 엣지 | DDoS 자동 차단 (Anycast) | 플랫폼 기본 제공 |
| HTTP 엔드포인트 | `express-rate-limit` | 세션 발급: IP당 10회/분 |
| WebSocket 메시지 | 메시지 빈도 제한 | 최대 120msg/초 (초과 시 드롭) |
| PIN 인증 | 오류 횟수 제한 | 5회 실패 → 세션 폐기 |
| 연결 수 | 세션 당 최대 2개 | 초과 접속 즉시 거부 |

```javascript
// WebSocket 메시지 속도 제한
const rateLimiter = new Map(); // clientId → { count, resetAt }

function checkRateLimit(clientId) {
  const now = Date.now();
  const limit = rateLimiter.get(clientId) || { count: 0, resetAt: now + 1000 };
  if (now > limit.resetAt) { limit.count = 0; limit.resetAt = now + 1000; }
  if (++limit.count > 120) return false; // 초당 120개 초과
  rateLimiter.set(clientId, limit);
  return true;
}
```

---

### 8.10 쿠키 / 세션 보안

WebSocket이 메인 통신이라 쿠키 의존도는 낮으나, 세션 관리 원칙을 명시한다.

- 세션 ID는 URL 파라미터로만 전달 (`?session=UUID`), 쿠키 미사용
- 추후 웹 관리 페이지 추가 시 쿠키 속성 강제 적용:

```
Set-Cookie: session=...; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=3600
```

- 세션 만료: PC 앱 종료 즉시 / 비활성 10분 후 자동 폐기
- 만료된 세션 ID로 접속 시 즉시 연결 거부 + 새 QR 안내

---

### 8.11 Secret 관리 / Rotation

```
❌ 하드코딩 금지: const SECRET = "abc123"
✅ 환경변수 사용: process.env.SESSION_SECRET
```

| Secret | 저장 위치 | 교체 주기 |
|--------|----------|----------|
| 릴레이 서버 서명 키 | Fly.io Secrets (`fly secrets set`) | 90일 |
| PIN 해시 Salt | 메모리 (세션 생명주기와 동일) | 세션마다 재생성 |
| TLS 인증서 | Fly.io 자동 관리 (Let's Encrypt) | 90일 자동 갱신 |

- `.env` 파일은 `.gitignore`에 반드시 포함
- 소스코드에 Secret 커밋 시 즉시 rotation

---

### 8.12 Audit Log

릴레이 서버에서 보안 관련 이벤트를 구조화된 로그로 기록한다.

```javascript
// 로그 포맷 (JSON)
{
  "ts": "2026-03-06T12:34:56Z",
  "event": "session_created" | "client_joined" | "auth_failed" | "rate_limited" | "invalid_message" | "session_expired",
  "sessionId": "a3f9****",   // 앞 4자리만 기록 (전체 노출 방지)
  "clientType": "pc" | "phone",
  "ip": "1.2.3.x",          // 마지막 옥텟 마스킹
  "detail": "..."
}
```

- 개인 식별 정보(full IP, 전체 세션 ID) 로그에 포함 금지
- 로그 보관: 7일 후 자동 삭제

---

### 8.13 에러 노출 차단

```javascript
// ❌ 내부 정보 노출
res.status(500).json({ error: err.stack, db: "mongodb://...", secret: process.env.SECRET });

// ✅ 안전한 에러 응답
res.status(500).json({ error: "Internal server error", code: "E500" });

// 내부 상세 에러는 서버 로그에만 기록
logger.error({ event: 'internal_error', detail: err.message });
```

- WebSocket 연결 거부 시: 표준 코드만 전달 (`4001: Unauthorized`, `4029: Rate Limited`)
- 스택 트레이스, DB 연결 정보, 환경변수 값 절대 클라이언트에 노출 금지

---

### 8.14 의존성 취약점 점검

```bash
# 개발 중 상시 점검
npm audit

# CI/CD 파이프라인에 통합 (GitHub Actions)
npm audit --audit-level=high  # high 이상 취약점 발견 시 빌드 실패

# 주기적 자동 업데이트
npx npm-check-updates -u
```

- `package-lock.json` 반드시 커밋 (의존성 버전 고정)
- 주요 의존성: `ws`, `express`, `express-rate-limit`, `uuid`, `bcrypt`
- 월 1회 `npm audit` 수동 검토 + 취약 패키지 즉시 업데이트

---

### 8.15 SSRF 방어

릴레이 서버는 외부 URL을 fetch하는 기능이 없으므로 SSRF 위험은 낮으나, 추후 웹훅 / 알림 기능 추가 시 적용한다.

- 외부 URL 요청 시 화이트리스트 도메인만 허용
- 내부 IP 대역(`169.254.x.x`, `10.x.x.x`, `192.168.x.x`) 요청 차단
- Fly.io 내부 네트워크 접근 URL 차단

---

### 8.16 보안 체크리스트 요약

| 항목 | Phase 1 | Phase 2+ |
|------|:-------:|:--------:|
| HTTPS / wss:// 강제 | ✅ | ✅ |
| HSTS 헤더 | ✅ | ✅ |
| CSP 헤더 | ✅ | ✅ |
| CORS 화이트리스트 | ✅ | ✅ |
| 메시지 입력 검증 | ✅ | ✅ |
| Rate Limiting | ✅ | ✅ |
| DDoS (Fly.io Anycast) | ✅ | ✅ |
| 세션 UUID 인증 | ✅ | ✅ |
| PIN 코드 인증 | ❌ | ✅ |
| Audit Log | ✅ | ✅ |
| 에러 노출 차단 | ✅ | ✅ |
| Secret 환경변수 관리 | ✅ | ✅ |
| Secret Rotation | ❌ | ✅ |
| 의존성 취약점 점검 | ✅ | ✅ |
| 최소 권한 (non-root) | ✅ | ✅ |
| 테넌트(세션) 격리 | ✅ | ✅ |
| CSRF 방어 | ✅ | ✅ |
| SSRF 방어 | N/A | ✅ |
| RBAC 역할 분리 | ❌ | ✅ |
| 쿠키 보안 속성 | N/A | ✅ |

---

## 9. 기술적 제약사항

- iOS Safari는 WakeLock API 미지원 → 화면 밝기 최대 유지로 대체
- nut-js는 Windows 전용 — macOS 지원 시 별도 백엔드 필요 (robotjs 등)
- 릴레이 서버 경유로 로컬 직접 연결 대비 레이턴시 증가 — Wi-Fi 환경 권장
- 릴레이 서버 장애 시 서비스 전체 중단 → 헬스체크 + 자동 재시작 필수
- Electron 앱 코드 서명 없으면 Windows Defender SmartScreen 경고 발생

---

## 10. 성공 지표

| 지표 | 목표값 | 측정 방법 |
|------|--------|-----------|
| 커서 반응 레이턴시 (Wi-Fi) | < 50 ms (p95) | 양 끝단 타임스탬프 비교 |
| 커서 반응 레이턴시 (모바일 데이터) | < 130 ms (p95) | 동일 |
| 연결 성공률 | > 99% | QR 스캔 → 연결 성공 로그 |
| 끊김 후 재연결 시간 | < 3 초 | 네트워크 단절 시뮬레이션 |
| 첫 연결 소요 시간 | < 10 초 (QR 스캔 기준) | 사용자 테스트 |
| 스크롤 토글 전환 응답 | 즉시 (< 1 프레임) | 수동 확인 |
| 배터리 소모 (폰) | < 5% / 30분 | 배터리 레벨 API 모니터링 |
| Phase 1 기능 완성 | 커서 이동 + 클릭 + 스크롤 토글 동작 | 수동 QA 체크리스트 |

---

## 11. 미결 사항

**Q1. 모바일 클라이언트 배포 방식 — PWA 유지 vs 네이티브 앱?**
PWA는 설치 불필요 장점, 네이티브(React Native / Flutter)는 햅틱·성능 우위

**Q2. 릴레이 서버 인프라 비용 및 운영 주체?**
Fly.io 무료 티어로 시작, 트래픽 증가 시 비용 모델 검토 필요 (유료 플랜 or 사용자 자체 호스팅 지원)

**Q3. macOS / Linux 서버 지원 우선순위는?**
robotjs(macOS) 또는 PyAutoGUI로 백엔드 추상화 검토

**Q4. 다중 PC 연결 (폰 1대 → PC 여러 대) 필요한가?**
Phase 3에서 연결 목록 UI 추가 검토

**Q5. 오픈소스 공개 여부?**
GitHub 공개 + MIT 라이선스 고려 중 (릴레이 서버 셀프호스팅 가이드 포함)

---

*Confidential · Internal Use Only*
