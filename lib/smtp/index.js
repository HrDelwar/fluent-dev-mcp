import { register as registerEmails } from "./emails.js";

export function registerSmtpTools(server) {
  registerEmails(server);
}
