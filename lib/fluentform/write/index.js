import { register as forms } from "./forms.js";
import { register as submissions } from "./submissions.js";
import { register as notifications } from "./notifications.js";
import { register as postFeeds } from "./postFeeds.js";
import { register as payments } from "./payments.js";
import { register as integrations } from "./integrations.js";
import { register as meta } from "./meta.js";

export function registerFluentFormWriteTools(server) {
  forms(server);
  submissions(server);
  notifications(server);
  postFeeds(server);
  payments(server);
  integrations(server);
  meta(server);
}
