# Website image (Implementation Plan v3, section 20.3). Build from the repository root:
#   docker build -f apps/web/Dockerfile -t ownstream-web .
FROM node:22-slim AS build
WORKDIR /repo
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/package.json
COPY packages/look/package.json packages/look/package.json
COPY apps/web/package.json apps/web/package.json
# Only what the website needs; the host app and the server are not part of this image.
RUN npm ci -w apps/web -w packages/shared -w packages/look
COPY packages/shared packages/shared
COPY packages/look packages/look
COPY apps/web apps/web
COPY apps/host/assets/icon.png apps/host/assets/logo.png apps/host/assets/
RUN npm run build -w apps/web

FROM node:22-slim AS runtime
WORKDIR /app
RUN npm install --global serve@14
COPY --from=build --chown=node:node /repo/apps/web/dist ./dist
COPY --chown=node:node apps/web/serve.json ./dist/serve.json
COPY apps/web/docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod +x /usr/local/bin/docker-entrypoint.sh
USER node
ENV PORT=4173
EXPOSE 4173
ENTRYPOINT ["docker-entrypoint.sh"]
