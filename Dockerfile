FROM node:24-bookworm-slim

WORKDIR /app
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright

COPY package.json package-lock.json ./
RUN npm ci \
    && test -x node_modules/.bin/playwright \
    && npx playwright install --with-deps chromium \
    && chmod -R a+rX /ms-playwright \
    && npm cache clean --force \
    && rm -rf /var/lib/apt/lists/*

COPY . .
RUN npm run build \
    && install -d -o node -g node -m 0700 /data

ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 MULTY_DATA_DIR=/data
USER node
CMD ["node", "server.mjs"]
