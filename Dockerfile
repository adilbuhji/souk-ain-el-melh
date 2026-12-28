FROM node:22-alpine

WORKDIR /app

COPY package.json ./
COPY server ./server
COPY public ./public
COPY scripts ./scripts
COPY db ./db

RUN mkdir -p /var/data/uploads && chown -R node:node /app /var/data

ENV NODE_ENV=production
ENV PORT=3000
ENV HOST=0.0.0.0
ENV DB_PATH=/var/data/souq.db
ENV UPLOADS_DIR=/var/data/uploads
ENV COOKIE_SECURE=true

VOLUME ["/var/data"]

EXPOSE 3000

CMD ["node", "server/index.js"]
