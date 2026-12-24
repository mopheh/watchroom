# Stage 1: build the client into static files
FROM node:24-slim AS client
WORKDIR /app/client
COPY client/package*.json ./
RUN npm ci
COPY client/ ./
RUN npm run build

# Stage 2: the server, which also serves the built client
FROM node:24-slim
ENV NODE_ENV=production
WORKDIR /app/server
COPY server/package*.json ./
# tsx runs the TypeScript directly, so dev dependencies stay installed
RUN npm ci --include=dev
COPY server/ ./
COPY --from=client /app/client/dist /app/client/dist
EXPOSE 3000
CMD ["npm", "start"]
