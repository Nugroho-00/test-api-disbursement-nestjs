# ===== Build stage =====
FROM node:22-alpine AS builder
WORKDIR /app

COPY package*.json ./
COPY prisma ./prisma
RUN npm ci

COPY . .
# Generate client, build the app, and precompile the seed to plain JS so the
# runtime image can run it without ts-node.
RUN npx prisma generate && npm run build && npm run build:seed

# ===== Runtime stage =====
FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

COPY package*.json ./
COPY prisma ./prisma
COPY scripts ./scripts
RUN npm ci --omit=dev && npx prisma generate

COPY --from=builder /app/dist ./dist

EXPOSE 3000
CMD ["node", "dist/main"]
