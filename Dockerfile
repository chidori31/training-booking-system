FROM node:22-alpine

ENV NEXT_TELEMETRY_DISABLED=1 CHECKPOINT_DISABLE=1

WORKDIR /app

COPY package.json package-lock.json ./

RUN npm ci --no-fund --no-audit

COPY prisma ./prisma
RUN npm run db:generate

COPY . .

EXPOSE 3000

CMD ["npm", "run", "dev", "--", "-H", "0.0.0.0"]
