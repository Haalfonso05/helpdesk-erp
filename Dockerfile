# Imagen única: compila el frontend y lo sirve desde la API (todo en http://localhost:4000)
FROM node:20-alpine AS frontend
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

FROM node:20-alpine
WORKDIR /app
COPY backend/package*.json backend/
RUN cd backend && npm ci --omit=dev --no-audit --no-fund
COPY backend/ backend/
COPY --from=frontend /app/frontend/dist frontend/dist
COPY docker/iniciar.sh /app/iniciar.sh
ENV NODE_ENV=production PORT=4000
EXPOSE 4000
CMD ["sh", "/app/iniciar.sh"]
