# Wingwise web server. Used by Hugging Face Spaces (free, no card) and any Docker host.
FROM node:22-alpine

ENV NODE_ENV=production \
    PORT=7860 \
    HOME=/home/node

WORKDIR /home/node/app
COPY --chown=node:node . .
USER node

EXPOSE 7860
HEALTHCHECK CMD wget -qO- http://127.0.0.1:7860/api/health || exit 1
CMD ["node", "server.js"]
