# Ação Games: API + site num único serviço (Railway)
FROM node:24-slim
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/core/package.json packages/core/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci
COPY . .
RUN npm run build
ENV NODE_ENV=production
WORKDIR /app/apps/api
EXPOSE 3333
CMD ["node", "dist/server.js"]
