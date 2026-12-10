# Shared production image for Agentic Market Agent Read Layer (app/), Workers (workers/), and Operator CLIs (scripts/)
# Preserves the monorepo workspace layout so workers/ & scripts/ can resolve ../app/src/solana/*
FROM oven/bun:1-slim

ARG GIT_SHA=dev
ENV GIT_SHA=${GIT_SHA}

WORKDIR /workspace

# Install production dependencies for app/ and workers/ (@anchor-lang/core, @solana/web3.js, @solana/spl-token)
COPY app/package.json app/bun.lock /workspace/app/
RUN cd /workspace/app && bun install --frozen-lockfile --production --backend=copyfile

COPY workers/package.json workers/bun.lock /workspace/workers/
RUN cd /workspace/workers && bun install --frozen-lockfile --production --backend=copyfile

# Copy runtime source, exported Anchor IDL, and operator CLI scripts
COPY app/src /workspace/app/src
COPY workers/src /workspace/workers/src
COPY scripts /workspace/scripts

ENV NODE_ENV=production
WORKDIR /workspace/app

EXPOSE 3001

CMD ["bun", "run", "src/index.ts"]
