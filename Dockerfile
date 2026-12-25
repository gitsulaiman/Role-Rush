FROM node:20-bookworm-slim

WORKDIR /app

# Install backend dependencies first for layer caching
COPY Backend/package*.json ./Backend/
WORKDIR /app/Backend
RUN npm ci --omit=dev

# Install Playwright Chromium & system dependencies for headless auto-apply
RUN npx playwright install --with-deps chromium

# Copy backend source
COPY Backend/ ./

ENV NODE_ENV=production
ENV PORT=5000

EXPOSE 5000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 5000) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["npm", "start"]
