import { register as registerContacts } from "./contacts.js";
import { register as registerCampaigns } from "./campaigns.js";
import { register as registerAutomations } from "./automations.js";
import { register as registerWebhooks } from "./webhooks.js";

export function registerCrmTools(server) {
  registerContacts(server);
  registerCampaigns(server);
  registerAutomations(server);
  registerWebhooks(server);
}
