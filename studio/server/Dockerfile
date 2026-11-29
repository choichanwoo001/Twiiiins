FROM node:24-alpine

WORKDIR /app
RUN apk add --no-cache git

COPY package*.json ./
RUN npm ci --omit=dev

COPY src ./src

ENV NODE_ENV=production
ENV STUDIO_PORT=4170
ENV STUDIO_DATA_DIR=/app/data

EXPOSE 4170
CMD ["node", "src/index.js"]
