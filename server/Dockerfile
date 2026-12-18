# TransCOM exam API on Railway. Built from the REPO ROOT (Railway: no root directory; service variable
# RAILWAY_DOCKERFILE_PATH=server/Dockerfile), because the server runs ../apps-script/exam/Code.gs unchanged.
# The root .dockerignore sends only server/ and that one Code.gs. Guide: server/README-RAILWAY-TH.md
FROM node:22-slim
ENV NODE_ENV=production
WORKDIR /app/server
COPY server/package.json server/package-lock.json /app/server/
RUN npm ci --omit=dev
COPY server /app/server
COPY apps-script/exam/Code.gs /app/apps-script/exam/Code.gs
USER node
CMD ["node", "index.js"]
