# One image for the assistant and the demo store. The embedding model is baked in, so the app
# starts fast and never needs the network.
# The full image has the compiler better-sqlite3 needs; the final image below is the slim one.
FROM node:24-bookworm AS build
WORKDIR /app
# onnxruntime-node would otherwise download several hundred MB of GPU libraries, and node-gyp the
# Node headers that are already here.
ENV ONNXRUNTIME_NODE_INSTALL_CUDA=skip npm_config_nodedir=/usr/local \
    NEXT_TELEMETRY_DISABLED=1 NEXT_OUTPUT=standalone
COPY package.json package-lock.json ./
# The second tries are for a network hiccup: one failed download fails the whole step.
RUN npm ci --no-audit --no-fund || npm ci --no-audit --no-fund
COPY . .
RUN export MODEL_CACHE_DIR=/app/models; npm run model:download || npm run model:download
RUN npm run build

FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3201 \
    HOSTNAME=0.0.0.0 \
    DATABASE_PATH=/data/app.sqlite \
    MODEL_CACHE_DIR=/app/models \
    ALLOW_MODEL_DOWNLOAD=false
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
COPY --from=build /app/models ./models
COPY --from=build /app/samples/help-centre ./samples/help-centre
COPY --from=build /app/demo-site ./demo-site
COPY --from=build /app/scripts/customer-site.mjs ./scripts/customer-site.mjs
RUN mkdir /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 3201
HEALTHCHECK --interval=10s --timeout=5s --start-period=60s --start-interval=2s \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "server.js"]
