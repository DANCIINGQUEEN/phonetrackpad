FROM node:20-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --only=production
COPY src/ ./src/
COPY public/ ./public/
USER node
EXPOSE 8080
CMD ["node", "src/index.js"]
