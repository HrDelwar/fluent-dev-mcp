import { register as webhooks } from "./webhooks.js";
import { register as segments } from "./segments.js";

export function registerCrmWriteTools(server) {
  webhooks(server);
  segments(server);
}
