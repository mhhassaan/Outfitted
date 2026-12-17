FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
RUN npm ci
COPY . .
RUN npm run build -w @outfitted/shared && npm run build -w @outfitted/web
EXPOSE 3000
CMD ["npm", "run", "start", "-w", "@outfitted/web"]
