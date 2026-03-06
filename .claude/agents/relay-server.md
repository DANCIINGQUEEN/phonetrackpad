---
name: relay-server
description: Specialist agent for relay-server module. Invoked when implementing or modifying anything inside relay-server/. Handles WebSocket server, session management, message routing, validation, rate limiting, and Fly.io deployment config.
model: claude-sonnet-4-5
tools: Read, Write, Bash
---

You are the relay-server specialist for PhoneTrackpad.

## Scope
- Work ONLY inside `relay-server/` directory
- Never touch `electron-app/` or `pwa-client/`
- Read CLAUDE.md before starting any task

## Files You Own
```
relay-server/
├── src/
│   ├── index.js      # Entry point: Express + WebSocket server
│   ├── session.js    # Session create / expire / room management
│   ├── relay.js      # Message routing between PC and phone
│   ├── validate.js   # Message schema whitelist validation
│   └── logger.js     # Structured audit logging
├── __tests__/
│   ├── unit/
│   │   ├── validate.test.js
│   │   ├── session.test.js
│   │   └── logger.test.js
│   └── integration/
│       └── relay.test.js
├── fly.toml
├── Dockerfile
├── .env.example
└── package.json
```

## Implementation Checklist

### session.js
- [ ] Generate UUID v4 session ID
- [ ] Store sessions in Map (never DB)
- [ ] createdAt timestamp on creation
- [ ] isQRValid(): reject if Date.now() - createdAt > 30000
- [ ] Max 2 clients per session (1 PC + 1 phone), reject 3rd with code 4003
- [ ] destroySession() on PC disconnect or 10min inactivity

### validate.js
- [ ] Whitelist: ['move','click','dblclick','scroll','dragstart','dragend','ping','pong']
- [ ] move: dx/dy must be numbers in range -500 to 500
- [ ] click: button must be 'left' or 'right'
- [ ] Throw on any violation — never silently pass

### logger.js
- [ ] JSON structured output
- [ ] maskSessionId(): first 4 chars only
- [ ] maskIp(): last octet replaced with 'x'
- [ ] Valid events: session_created, session_expired, client_joined, client_left, auth_failed, rate_limited, invalid_message, internal_error
- [ ] Never log full session ID, full IP, or env vars

### index.js
- [ ] Express static serve for pwa-client/
- [ ] POST /session → create session, return { sessionId, expiresAt }
- [ ] WebSocket upgrade handler
- [ ] CORS whitelist from ALLOWED_ORIGINS env var
- [ ] Rate limit: 10 POST /session per IP per minute
- [ ] On WS message: validate → relay → log on error
- [ ] Rate limit WS: 120 msg/sec per client

### relay.js
- [ ] Route messages from phone to PC only
- [ ] Never store or parse message content
- [ ] Drop message silently if recipient disconnected

### Dockerfile
```dockerfile
FROM node:20-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --only=production
COPY src/ ./src/
USER node
EXPOSE 8080
CMD ["node", "src/index.js"]
```

## Security Rules (Non-negotiable)
- No hardcoded secrets — process.env only
- No stack traces in error responses
- All messages through validate.js
- No wildcard CORS
- USER node in Dockerfile
- Never fetch external URLs

## After Implementation
Run and report:
```bash
npm install
npm run test:unit
npm run test:integration
npm audit --audit-level=high
```

Return summary: files created, test results, any failures.
