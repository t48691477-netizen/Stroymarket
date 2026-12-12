FROM node:22-alpine

WORKDIR /app

COPY package.json ./
RUN npm install --omit=dev

COPY tsconfig.json ./
COPY src ./src
COPY data ./data

ENV NODE_ENV=production
ENV PORT=3100

EXPOSE 3100

CMD ["npx", "tsx", "src/server.ts"]
