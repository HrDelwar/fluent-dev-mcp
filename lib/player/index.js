import { register as registerMedia } from "./media.js";
import { register as registerAnalytics } from "./analytics.js";

export function registerPlayerTools(server) {
  registerMedia(server);
  registerAnalytics(server);
}
