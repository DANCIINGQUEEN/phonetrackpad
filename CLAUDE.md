# CLAUDE.md — PhoneTrackpad

> Read this file and PRD.md before starting any task.

---

## Project Summary

Turn a smartphone into a wireless PC trackpad via cloud relay.
- Phone touch → relay server → PC mouse control
- Network-agnostic (Wi-Fi or mobile data)
- Connect by scanning a QR code

---

## Directory Structure

```
PhoneTrackpad/
├── CLAUDE.md
├── PRD.md
├── assets/
│   └── icon.png           # App icon — use for Electron tray, PWA manifest, installer
├── relay-server/          # Node.js relay server — deploy to Fly.io
│   ├── src/
│   │   ├── index.js       # Entry point (WebSocket + Express)
│   │   ├── session.js     # Session creation / room management
│   │   ├── relay.js       # Message routing logic
│   │   ├── validate.js    # Message schema validation
│   │   └── logger.js      # Structured audit logging
│   ├── fly.toml
│   ├── Dockerfile
│   └── package.json
│
├── electron-app/          # Windows PC client
│   ├── src/
│   │   ├── main.js        # Electron main process
│   │   ├── tray.js        # System tray — use ../../assets/icon.png
│   │   ├── qr.js          # QR code generation + 30s countdown popup
│   │   ├── relay.js       # WebSocket connection to relay server
│   │   ├── mouse.js       # nut-js mouse control
│   │   ├── auth.js        # App password verification (Phase 2)
│   │   ├── trust.js       # Trusted device registry (Phase 2)
│   │   └── cursor.js      # Rainbow cursor effect (Phase 2)
│   ├── assets/
│   │   └── cursors/       # Animated rainbow cursor frames (.ani)
│   └── package.json
│
└── pwa-client/            # Mobile PWA (served as relay-server/public/)
    ├── index.html
    ├── app.js             # Touch event capture + WebSocket send
    ├── ui.js              # Status bar / scroll toggle button
    ├── haptic.js          # Vibration feedback
    └── manifest.json      # PWA icon → reference ../../assets/icon.png
```

---

## Tech Stack

| Module | Technology |
|--------|-----------|
| Relay server | Node.js 20 LTS + `ws` + `express` |
| Mouse control | `@nut-tree/nut-js` |
| PC packaging | `electron` + `electron-builder` |
| QR generation | `qrcode` |
| Auth hashing | `bcrypt` |
| Rate limiting | `express-rate-limit` |
| Session ID | `uuid` v4 |
| Deploy | Fly.io |

---

## Implementation Order (Phase 1)

Follow this order strictly. Do not skip or reorder.

```
1. relay-server  — WebSocket server + session room matching
2. relay-server  — Message validation + rate limiting + audit log
3. pwa-client    — Trackpad UI + touch events → WebSocket send
4. electron-app  — Relay connection + nut-js mouse control
5. electron-app  — QR generation + system tray
6. integration   — Full flow test: phone → relay → PC
```

---

## Coding Rules

### General
- Add a one-line comment at the top of every file describing its role
- Use `async/await` only — no callback style
- Always wrap async operations in `try/catch` — never silently ignore errors
- Use `logger.js` for all logging — no raw `console.log`

### Security — Non-negotiable
- **Never hardcode secrets** — always use `process.env`
- **Never expose stack traces in error responses** — return error code only
- **All incoming WebSocket messages must pass `validate.js`** — no exceptions
- **Never use wildcard CORS (`*`)** — whitelist only
- **Run container as non-root** — add `USER node` in Dockerfile
- Never use `eval()`
- Never assign to `innerHTML` directly — use `textContent` or DOM API
- Never fetch external URLs from relay server (SSRF prevention)
- Never commit `.env` to git — must be in `.gitignore`
- Never add unreviewed npm packages without checking `npm audit`

### relay-server
- Store session data in memory (Map only) — no database
- **QR expiry: 30 seconds from session creation** — reject with code `4401` after expiry
- PC UI must show 30s countdown timer — display "New QR" button on expiry
- Phone must show "QR expired, please generate a new one" message on `4401`
- Max 2 connections per session (1 PC + 1 phone) — reject any more
- Relay messages only — never parse or store message content

### pwa-client
- Vanilla JS only — no frameworks, no bundler
- Handle touch with `touchstart` / `touchmove` / `touchend`
- Call `preventDefault()` to block default browser scroll/zoom
- Send **relative delta** values for cursor movement, not absolute coordinates

### electron-app
- Use `nut-js` in `main.js` only — never in renderer process
- Use IPC for renderer ↔ main communication
- Config file path: `app.getPath('userData')/config.json`

---

## WebSocket Message Schema

Only these message types are allowed. Drop anything else immediately.

```javascript
const ALLOWED_TYPES = ['move', 'click', 'dblclick', 'scroll', 'dragstart', 'dragend', 'ping', 'pong'];

// Per-type required fields:
move      → { type, dx: number(-500~500), dy: number(-500~500) }
click     → { type, button: 'left' | 'right' }
dblclick  → { type }
scroll    → { type, dx: number, dy: number }
dragstart → { type }
dragend   → { type }
ping      → { type }
pong      → { type }
```

---

## Environment Variables

### relay-server
```
SESSION_SECRET=   # Min 32 random chars
PORT=8080
ALLOWED_ORIGINS=  # Comma-separated whitelist
NODE_ENV=production
```

### electron-app
```
RELAY_URL=wss://relay.phonetrackpad.io
```

---

## Rate Limits

| Target | Limit | On exceed |
|--------|-------|-----------|
| Session create API | 10 req/min per IP | 429 |
| WebSocket messages | 120 msg/sec per client | Drop message |
| PIN auth failures | 5 per session | Destroy session |
| WebSocket connections | 5 simultaneous per IP | Reject |

---

## Audit Log Format

Use this structure for all security events. Never use `console.log` directly.

```javascript
logger.info({
  ts: new Date().toISOString(),
  event: 'session_created',  // see events below
  sessionId: masked(id),     // first 4 chars only
  clientType: 'pc',          // 'pc' | 'phone'
  ip: maskIp(req.ip),        // last octet masked
  detail: ''
});

// Valid events:
// session_created / session_expired / client_joined / client_left
// auth_failed / rate_limited / invalid_message / internal_error
```

---

## Fly.io Deploy

```bash
# First deploy
cd relay-server
fly launch
fly secrets set SESSION_SECRET=<random> ALLOWED_ORIGINS=<domain>
fly deploy

# Subsequent deploys
fly deploy

# Check logs / status
fly logs
fly status
```

**Required fly.toml settings:**
```toml
[build]
  dockerfile = "Dockerfile"

[[services]]
  internal_port = 8080
  protocol = "tcp"

  [[services.tcp_checks]]
    interval = "10s"
    timeout = "2s"

[env]
  NODE_ENV = "production"
  PORT = "8080"
```

---

## App Password + Trusted Device (Phase 2)

Two independent auth layers that work together to verify both PC owner and phone owner.

### Layer 1 — App Password (`auth.js`)

Prompted on every app launch. Must pass before QR can be generated.

```javascript
// First install: prompt to set password → store bcrypt hash in config.json
// Every launch: prompt password → bcrypt.compare() → allow or exit
// Config path: app.getPath('userData')/config.json
// { "passwordHash": "$2b$10$...", "trustedDevices": [...] }
```

- Minimum 8 characters
- No recovery — if forgotten, user must reinstall and re-register devices
- Never store plaintext password anywhere

### Layer 2 — Trusted Device Registry (`trust.js`)

On first connection from any phone, show approval popup on PC screen.

```
New device connection popup:
┌────────────────────────────────────────┐
│  ⚠️  New device wants to connect       │
│                                        │
│  Device : iPhone 16 Pro                │
│  ID     : a1b2c3d4****  (masked)       │
│                                        │
│  [Register as trusted]  [Once only]  [Block] │
└────────────────────────────────────────┘
```

**"Register as trusted"** → save device fingerprint + deviceId to config.json
**"Once only"** → allow this session only, ask again next time
**"Block"** → add to blocklist, auto-reject future attempts from this device

Subsequent connections from registered device → skip popup, auto-connect.

### Phone Fingerprint

Combine browser fingerprint + localStorage UUID. Send both on every connection attempt.

```javascript
// pwa-client: collect on load
const fingerprint = await hashFingerprint([
  navigator.userAgent,
  navigator.language,
  `${screen.width}x${screen.height}`,
  navigator.hardwareConcurrency,
  Intl.DateTimeFormat().resolvedOptions().timeZone
]);
const deviceId = localStorage.getItem('pt_device_id') ?? crypto.randomUUID();
localStorage.setItem('pt_device_id', deviceId);

// Send with every connection: { fingerprint, deviceId }
```

```javascript
// electron-app/trust.js: verify on connection
function isTrustedDevice({ fingerprint, deviceId }) {
  const trusted = loadConfig().trustedDevices;
  return trusted.some(d => d.fingerprint === fingerprint && d.deviceId === deviceId);
}
```

### Trusted Device List UI

In app settings window, show registered devices with option to remove:

```
Trusted Devices:
  ● iPhone 16 Pro   a1b2****   Last connected: 2026-03-06   [Remove]
  ● Galaxy S25      f3e4****   Last connected: 2026-03-01   [Remove]
```

### Rules
- QR 30s expiry still applies even for trusted devices
- Blocklisted devices → reject with code `4403 Blocked` before QR validation
- Store trusted device list in `config.json` — never in relay server

---

## Rainbow Cursor Effect (Phase 2)

When a phone connects, replace the Windows mouse cursor with an animated rainbow glow cursor — like the Super Star item in Mario Kart. Revert to the default cursor on disconnect.

### Behavior

```
Phone connects    → swap system cursor to rainbow .ani file → loop animation
Phone disconnects → restore original system cursor immediately
```

### Implementation

**cursor.js** — handles cursor swap via Win32 API through Electron

```javascript
// On connect
activateRainbowCursor();   // SetSystemCursor() with rainbow .ani

// On disconnect
restoreDefaultCursor();    // restore saved original cursor
```

Use `node-ffi-napi` or `electron` native module to call Win32 `SetSystemCursor()`:

```javascript
// Win32 cursor IDs to replace
const CURSORS_TO_REPLACE = [
  32512,  // IDC_ARROW (normal)
  32513,  // IDC_IBEAM (text)
  32514,  // IDC_WAIT (busy)
  32515,  // IDC_CROSS
];
```

### Rainbow .ani File — Frame Spec

Generate 12 frames, each a 32×32 PNG with arrow cursor + glow halo, cycling through hues:

| Frame | Hue | Glow color |
|-------|-----|------------|
| 1 | 0° | 🔴 Red |
| 2 | 30° | 🟠 Orange |
| 3 | 60° | 🟡 Yellow |
| 4 | 120° | 🟢 Green |
| 5 | 180° | 🩵 Cyan |
| 6 | 210° | 🔵 Blue |
| 7 | 270° | 🟣 Purple |
| 8 | 300° | 🩷 Pink |
| 9~12 | reverse | fade back to red |

- Frame rate: 60ms per frame (fast rainbow spin like Mario Kart Superstar)
- Glow radius: 8px soft blur around cursor shape
- Cursor hotspot: top-left (0, 0)
- Generate `.ani` file from frames using `ani-cursor` npm package

### Build Script

Auto-generate `cursors/rainbow.ani` at build time — do not hand-craft:

```bash
# Generate rainbow frames + pack into .ani
node scripts/generate-rainbow-cursor.js
# Output: electron-app/assets/cursors/rainbow.ani
```

### Cleanup Rule

Always save the original cursor handle before swapping, and restore it:
- On phone disconnect
- On app quit
- On any uncaught exception (use `process.on('uncaughtException')`)

Never leave the system stuck with the rainbow cursor after the app closes.

---

## App Icon

Source file: `assets/icon.png`

| Where | Format | Size | Notes |
|-------|--------|------|-------|
| Electron tray | `.png` | 16×16, 32×32 | Resize from source with `electron` built-in `nativeImage` |
| Electron installer | `.ico` | 256×256 | Convert `icon.png` → `icon.ico` using `png-to-ico` |
| PWA manifest | `.png` | 192×192, 512×512 | Resize from source |
| PWA favicon | `.png` | 32×32 | |

Claude Code must auto-generate all required sizes from `assets/icon.png` at build time. Do not manually create resized copies — generate them via build script.

```bash
# Example: generate all sizes using sharp
npx sharp-cli -i assets/icon.png -o electron-app/assets/icon.ico --width 256 --height 256
```

---

## Agent Workflow

Specialist agents are defined in `.claude/agents/`. Claude automatically delegates to them based on task type.

### Available Agents

| Agent | Model | Scope |
|-------|-------|-------|
| `orchestrator` | Opus | Plans phases, delegates tasks, verifies results |
| `relay-server` | Sonnet | relay-server/ only |
| `pwa-client` | Sonnet | pwa-client/ only |
| `electron-app` | Sonnet | electron-app/ only |
| `tester` | Sonnet | __tests__/ only — never touches feature code |

### How to Start

```
# Start Phase 1 (fully orchestrated):
"Read CLAUDE.md and PRD.md. Act as orchestrator and start Phase 1."

# Start a specific module only:
"Read CLAUDE.md. Implement the relay-server module."

# Run tests only:
"Read CLAUDE.md. Run all tests for relay-server and report results."
```

### Execution Order (Phase 1)

```
[Sequential] orchestrator reads CLAUDE.md + PRD.md → plans tasks
      ↓
[Sequential] relay-server agent → implements relay-server/
      ↓
[Sequential] tester agent → unit + integration tests → MUST PASS
      ↓
[Parallel]   pwa-client agent    electron-app agent
             (pwa-client/)       (electron-app/)
      ↓
[Sequential] tester agent → E2E full flow test
      ↓
[Sequential] orchestrator → final report
```

### Agent Boundaries (Strictly Enforced)
- Each agent works in its own directory only
- tester reports bugs, never fixes feature code
- No agent proceeds past a failing test gate
- On failure: stop and report to user — never auto-proceed

---

## Testing

### Framework & Tools

| Type | Tool | Scope |
|------|------|-------|
| Unit | Jest | validate.js, session.js, logger.js, mouse.js |
| Integration | Jest + `ws` client mock | relay-server room matching, message routing |
| E2E | Jest + real WebSocket + nut-js | full flow: phone touch → relay → PC mouse moves |
| Load | `autocannon` | relay server throughput + DDoS simulation |

Install:
```bash
npm install --save-dev jest @types/jest autocannon
```

---

### Directory Structure

```
relay-server/
└── src/
    └── __tests__/
        ├── unit/
        │   ├── validate.test.js     # message schema validation
        │   ├── session.test.js      # session create / expire / room limit
        │   └── logger.test.js       # log masking (IP, sessionId)
        ├── integration/
        │   └── relay.test.js        # WebSocket room matching + message routing
        └── e2e/
            └── fullflow.test.js     # phone → relay → PC mouse control

electron-app/
└── src/
    └── __tests__/
        ├── unit/
        │   └── mouse.test.js        # nut-js move / click / scroll
        └── e2e/
            └── trackpad.test.js     # touch delta → actual cursor position
```

---

### Unit Tests — What to Cover

**validate.test.js**
```javascript
// Must test:
✓ valid message types pass
✓ unknown type is rejected
✓ move dx/dy out of range (-500~500) is rejected
✓ click with invalid button value is rejected
✓ missing required fields are rejected
✓ non-object payload is rejected
```

**session.test.js**
```javascript
// Must test:
✓ session created with UUID v4 format
✓ QR valid within 30s → connection accepted
✓ QR expired after 30s → rejected with code 4401
✓ new QR issued after expiry → fresh UUID, fresh 30s window
✓ max 2 clients per session — 3rd connection rejected
✓ session expires on PC disconnect
✓ session expires after 10min inactivity
✓ expired session ID rejected on reconnect
✓ two sessions are fully isolated (no cross-room message leak)
```

**logger.test.js**
```javascript
// Must test:
✓ sessionId masked to first 4 chars only
✓ IP last octet masked (e.g. 1.2.3.x)
✓ SECRET / env vars never appear in log output
✓ all valid event types accepted
```

---

### Integration Tests — What to Cover

**relay.test.js** — spin up a real WebSocket server in-process

```javascript
// Must test:
✓ PC connects → gets session ID
✓ phone connects with valid session ID → joined successfully
✓ phone sends move event → PC receives it unchanged
✓ phone sends invalid message → dropped, PC receives nothing
✓ rate limit: 121 msg/sec → 121st message dropped
✓ 3rd client connection → rejected with code 4003
✓ PC disconnects → session destroyed → phone gets disconnect event
✓ two separate sessions: messages never cross rooms
```

---

### E2E Tests — What to Cover

**fullflow.test.js** — requires real network + nut-js (run locally only, skip in CI)

```javascript
// Must test:
✓ phone sends move {dx:10, dy:10} → PC cursor moves ~10px in both axes
✓ phone sends click {button:'left'} → left mouse button fires
✓ phone sends scroll {dx:0, dy:-100} → scroll event fires
✓ scroll toggle ON: swipe → scroll event (not cursor move)
✓ scroll toggle OFF: swipe → cursor move (not scroll)
✓ relay reconnects within 3s after network drop
```

> E2E tests move the real mouse cursor. Do not run while actively using the PC.
> Add `@e2e` tag and run separately: `npm run test:e2e`

---

### Load Tests — What to Cover

**Run with `autocannon`:**

```bash
# Session create endpoint — should handle burst
autocannon -c 100 -d 10 https://relay.phonetrackpad.io/session

# WebSocket throughput — 120 msg/sec per client limit
node load/ws-flood.js --clients 10 --rate 200
```

```javascript
// Must verify:
✓ 120 msg/sec per client: messages delivered without drop
✓ 121+ msg/sec: excess messages dropped, no crash
✓ 100 concurrent session creates: rate limit kicks in at 10 req/min per IP
✓ relay server stable under 50 concurrent sessions
✓ memory does not grow unboundedly over 10min load run
```

---

### npm Scripts

Add to each `package.json`:

```json
"scripts": {
  "test": "jest --testPathIgnorePatterns=e2e",
  "test:unit": "jest src/__tests__/unit",
  "test:integration": "jest src/__tests__/integration",
  "test:e2e": "jest src/__tests__/e2e --runInBand",
  "test:load": "node load/ws-flood.js",
  "test:coverage": "jest --coverage --testPathIgnorePatterns=e2e"
}
```

---

### CI Rules (GitHub Actions)

- Run `test:unit` + `test:integration` on every push
- E2E tests: local only — **never run in CI** (requires real mouse + display)
- Load tests: manual trigger only
- Coverage threshold: **80% minimum** — fail build if below
- `npm audit --audit-level=high` runs alongside tests — fail on any high/critical

---

### Coverage Targets

| Module | Min Coverage |
|--------|-------------|
| validate.js | 100% |
| session.js | 90% |
| relay.js | 85% |
| logger.js | 90% |
| mouse.js | 70% (nut-js calls are mocked) |

---

## Definition of Done

Every module must satisfy all of the following before considered complete.

- [ ] `npm audit` — zero high/critical vulnerabilities
- [ ] All WebSocket messages pass validation
- [ ] Rate limiting verified working
- [ ] No stack traces in error responses
- [ ] `.env` listed in `.gitignore`
- [ ] `fly status` healthy after deploy
- [ ] Unit tests passing — coverage meets targets
- [ ] Integration tests passing
- [ ] E2E test passed locally (phone → relay → PC mouse moves)
- [ ] Load test: no crash at 50 concurrent sessions
