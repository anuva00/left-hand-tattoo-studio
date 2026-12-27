FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY build.mjs index.html ./
COPY css css
COPY js js
COPY assets assets
RUN npm run build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production DATA_DIR=/data PORT=8080
COPY server/server.mjs ./
COPY --from=build ["/app/Left Hand Tattoo Studio.html", "./studio.html"]
VOLUME /data
EXPOSE 8080
HEALTHCHECK --interval=60s --timeout=5s --start-period=10s CMD wget -qO /dev/null http://127.0.0.1:8080/api/studio || exit 1
CMD ["node", "server.mjs"]
