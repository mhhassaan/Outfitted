FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY packages/shared/package.json packages/shared/
RUN npm ci
COPY . .
RUN npm run build -w @outfitted/shared && npx prisma generate --schema apps/api/prisma/schema.prisma && npm run build -w @outfitted/api
EXPOSE 3001
CMD ["node", "apps/api/dist/main"]
