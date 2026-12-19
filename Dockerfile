FROM node:24.24.0-bookworm-slim
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-fund --no-audit && npm cache clean --force
COPY --chown=node:node src ./src
COPY --chown=node:node scripts ./scripts
COPY --chown=node:node config ./config
COPY --chown=node:node assets ./assets
RUN mkdir -p /app/data /app/backups && chown -R node:node /app/data /app/backups
USER node
CMD ["node", "--env-file-if-exists=.env", "src/index.js"]
