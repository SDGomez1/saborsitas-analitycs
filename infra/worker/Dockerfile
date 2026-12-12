FROM mcr.microsoft.com/playwright:v1.65.2-noble
WORKDIR /app
COPY infra/worker/package.json infra/worker/package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY lib/vendty-browser.mjs ./lib/vendty-browser.mjs
COPY lib/vendty-cash.mjs ./lib/vendty-cash.mjs
COPY scripts/vendty-worker.mjs ./scripts/vendty-worker.mjs
USER pwuser
CMD ["node", "scripts/vendty-worker.mjs", "--once"]
