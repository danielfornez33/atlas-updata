FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY server/package.json server/package.json
COPY web/package.json web/package.json
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/package.json /app/package-lock.json ./
COPY --from=build /app/server/package.json server/package.json
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/server/src server/src
COPY --from=build /app/server/tsconfig.json server/tsconfig.json
COPY --from=build /app/web/dist web/dist
COPY --from=build /app/README.md README.md
RUN mkdir -p server/data && chown -R node:node /app
USER node
EXPOSE 8787
VOLUME ["/app/server/data"]
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 CMD node -e "fetch('http://127.0.0.1:8787/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "node_modules/tsx/dist/cli.mjs", "server/src/index.ts"]
