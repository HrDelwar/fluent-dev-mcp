import { createServer, startServer } from "./lib/wp.js";
import { registerCoreTools } from "./lib/core/index.js";
import { registerFluentFormTools } from "./lib/fluentform/index.js";
import { registerFluentFormWriteTools } from "./lib/fluentform/write/index.js";
import { registerCommunityTools } from "./lib/community/index.js";
import { registerCommunityWriteTools } from "./lib/community/write/index.js";
import { registerPlayerTools } from "./lib/player/index.js";
import { registerPlayerWriteTools } from "./lib/player/write/index.js";
import { registerCartTools } from "./lib/cart/index.js";
import { registerCartWriteTools } from "./lib/cart/write/index.js";
import { registerCrmTools } from "./lib/crm/index.js";
import { registerCrmWriteTools } from "./lib/crm/write/index.js";
import { registerSmtpTools } from "./lib/smtp/index.js";
import { registerCrossTools } from "./lib/cross/index.js";
import { registerDevTools } from "./lib/dev/index.js";
import { registerAcfTools } from "./lib/acf/index.js";
import { registerAcfWriteTools } from "./lib/acf/write/index.js";

// Global error handlers — prevent server crash
process.on("uncaughtException", (err) => {
  process.stderr.write(`[fluent-dev-mcp] Uncaught exception: ${err.message}\n`);
});
process.on("unhandledRejection", (err) => {
  process.stderr.write(`[fluent-dev-mcp] Unhandled rejection: ${err}\n`);
});

const server = createServer();

// Read tools
registerCoreTools(server);
registerFluentFormTools(server);
registerCommunityTools(server);
registerPlayerTools(server);
registerCartTools(server);
registerCrmTools(server);
registerSmtpTools(server);
registerCrossTools(server);
registerDevTools(server);
registerAcfTools(server);

// Write tools
registerFluentFormWriteTools(server);
registerCommunityWriteTools(server);
registerPlayerWriteTools(server);
registerCartWriteTools(server);
registerAcfWriteTools(server);
registerCrmWriteTools(server);

await startServer(server);
