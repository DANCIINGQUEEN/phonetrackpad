FROM node:20-alpine
WORKDIR /app

# relay-server dependencies
COPY relay-server/package*.json ./relay-server/
RUN cd relay-server && npm ci --only=production

# relay-server source + pwa-client static files
COPY relay-server/src/ ./relay-server/src/
COPY pwa-client/ ./pwa-client/

WORKDIR /app/relay-server
USER node
EXPOSE 8080
CMD ["node", "src/index.js"]
