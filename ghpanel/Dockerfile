FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run pack

FROM node:22-alpine
WORKDIR /app
ENV PORT=3000 PANEL_DATA_DIR=/app/data
COPY --from=build /app/dist ./
VOLUME ["/app/data"]
EXPOSE 3000
CMD ["node", "start.js"]
