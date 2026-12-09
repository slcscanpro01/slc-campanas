# Versión en internet (Railway). La app de escritorio no usa este archivo.
FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production SLC_CLOUD=1
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY . .
CMD ["node", "server.js"]
