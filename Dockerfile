FROM oven/bun:1.5.0-alpine AS build
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production
COPY index.js ./
RUN bun build index.js --compile --aot -e ffmpeg-static --outfile=radio

FROM alpine
RUN apk add --no-cache ffmpeg libstdc++
WORKDIR /app
COPY --from=build /app/radio /usr/local/bin/radio
ENV CONFIG=/config/config.json
CMD ["radio"]
