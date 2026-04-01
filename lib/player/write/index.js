import { register as media } from "./media.js";
import { register as analytics } from "./analytics.js";

export function registerPlayerWriteTools(server) {
  media(server);
  analytics(server);
}
