FROM node:20-bookworm-slim

# System libraries required by Remotion's pinned Chrome Headless Shell and FFmpeg.
RUN apt-get update && apt-get install -y --no-install-recommends \
  ffmpeg \
  ca-certificates \
  fonts-liberation \
  libnss3 \
  libdbus-1-3 \
  libatk1.0-0 \
  libgbm-dev \
  libasound2 \
  libxrandr2 \
  libxkbcommon-dev \
  libxfixes3 \
  libxcomposite1 \
  libxdamage1 \
  libatk-bridge2.0-0 \
  libpango-1.0-0 \
  libcairo2 \
  libcups2 \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package*.json ./
RUN npm install

# Install the browser version tested and pinned by the installed Remotion release.
RUN npx remotion browser ensure

COPY . .
# Build the Remotion site at image-build time, outside the 512 MB runtime container budget.
RUN npx remotion bundle src/index.jsx --out-dir=build

ENV NODE_ENV=production
EXPOSE 3000
CMD ["npm","start"]
