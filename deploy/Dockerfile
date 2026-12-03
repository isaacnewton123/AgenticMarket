# Shared production image for Agentic Market Agent Read Layer (app/) and Workers (workers/)
# Preserves the monorepo workspace layout so workers/ can resolve ../../../app/src/abi/*
FROM oven/bun:1-slim

WORKDIR /workspace

# Install production dependencies for app/ (includes viem@2.58.8 also required by workers/)
COPY app/package.json app/bun.lock /workspace/app/
RUN cd /workspace/app && bun install --frozen-lockfile --production --backend=copyfile

COPY workers/package.json workers/bun.lock /workspace/workers/
RUN ln -s /workspace/app/node_modules /workspace/workers/node_modules

# Copy runtime source only
COPY app/src /workspace/app/src
COPY workers/src /workspace/workers/src

ENV NODE_ENV=production
WORKDIR /workspace/app

EXPOSE 3001

CMD ["bun", "run", "src/index.ts"]
