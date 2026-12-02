import { createApp } from "./app.ts";

const runtime = createApp();
runtime.indexer.start();

const server = runtime.app.listen({
  port: runtime.config.port,
  hostname: runtime.config.host,
});

console.log(
  `Agentic Market Read Layer listening on http://${server.server?.hostname ?? runtime.config.host}:${server.server?.port ?? runtime.config.port} (chainId=${runtime.config.chainId})`,
);

function shutdown(signal: string) {
  console.log(`Received ${signal}; shutting down Agentic Market Read Layer...`);
  runtime.indexer.stop();
  void runtime.app.stop().finally(() => {
    process.exit(0);
  });
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
