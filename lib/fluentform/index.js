import { register as forms } from "./forms.js";
import { register as fields } from "./fields.js";
import { register as submissions } from "./submissions.js";
import { register as payments } from "./payments.js";
import { register as integrations } from "./integrations.js";
import { register as analytics } from "./analytics.js";
import { register as logs } from "./logs.js";
import { register as permissions } from "./permissions.js";

export function registerFluentFormTools(server) {
  forms(server);
  fields(server);
  submissions(server);
  payments(server);
  integrations(server);
  analytics(server);
  logs(server);
  permissions(server);
}
