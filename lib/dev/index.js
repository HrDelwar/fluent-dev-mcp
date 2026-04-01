import { register as registerHooks } from "./hooks.js";
import { register as registerTables } from "./tables.js";
import { register as registerAudit } from "./audit.js";
import { register as registerConfig } from "./config.js";
import { register as registerSecurity } from "./security.js";
import { register as registerPreReview } from "./pre-review.js";

export function registerDevTools(server) {
  registerHooks(server);
  registerTables(server);
  registerAudit(server);
  registerConfig(server);
  registerSecurity(server);
  registerPreReview(server);
}
