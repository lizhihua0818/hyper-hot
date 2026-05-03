FROM node:20-alpine

WORKDIR /app

COPY package.json ./
RUN npm install --production

COPY public/ ./public/
COPY server.js ./

EXPOSE 3000

ENV PORT=3000
ENV CACHE_TTL=300000

CMD ["node", "server.js"]
