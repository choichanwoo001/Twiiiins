FROM node:24-alpine AS builder
WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .
ARG VITE_TWIIIINS_PREVIEW_URL=/preview
ENV VITE_TWIIIINS_PREVIEW_URL=${VITE_TWIIIINS_PREVIEW_URL}
RUN npm run build

FROM nginx:alpine
COPY --from=builder /app/dist /usr/share/nginx/html
EXPOSE 80
