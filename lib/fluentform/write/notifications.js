import { dbQuery, t, z, ok, err, escSql, safeInt } from "../../wp.js";
import { requireConfirm, dbWrite, now } from "../../shared.js";

const DEFAULT_NOTIFICATION = {
  name: "Admin Notification",
  sendTo: { type: "email", email: "{wp.admin_email}", field: "" },
  fromName: "",
  fromEmail: "{wp.admin_email}",
  replyTo: "{input.email}",
  subject: "New submission from {inputs.names}",
  message: "{all_data}",
  conditionals: { status: false, type: "all" },
  enabled: true,
};

function getNotifications(fid) {
  const existing = dbQuery(`SELECT value FROM ${t("fluentform_form_meta")} WHERE form_id = ${fid} AND meta_key = 'notifications' LIMIT 1`);
  try {
    const lines = existing.split("\n").filter(l => l.trim() && !l.startsWith("value"));
    const raw = lines.join("\n").trim();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [parsed];
  } catch {
    return [];
  }
}

function saveNotifications(fid, notifications) {
  const val = escSql(JSON.stringify(notifications));
  const existingRow = dbQuery(`SELECT id FROM ${t("fluentform_form_meta")} WHERE form_id = ${fid} AND meta_key = 'notifications' LIMIT 1`);
  if (existingRow.match(/\d+/)) {
    dbWrite(`UPDATE ${t("fluentform_form_meta")} SET value = '${val}' WHERE form_id = ${fid} AND meta_key = 'notifications'`);
  } else {
    dbWrite(`INSERT INTO ${t("fluentform_form_meta")} (form_id, meta_key, value) VALUES (${fid}, 'notifications', '${val}')`);
  }
}

export function register(server) {
  server.tool(
    "ff_notification_write",
    "Write FluentForm notifications: add, update, delete, test trigger.",
    {
      action: z.enum(["add", "update", "delete", "test_trigger"]),
      form_id: z.coerce.number().describe("Form ID"),
      notification_json: z.string().optional().describe('Notification JSON: {name, sendTo:{type:"email",email,field}, fromName, fromEmail, replyTo, subject, message, conditionals:{status:bool,type:"all"}, enabled:bool}. Omit to use default admin notification.'),
      notification_index: z.coerce.number().optional().describe("Notification index in array (for update/delete)"),
      confirm: z.boolean().describe("Must be true to execute write operation"),
    },
    async (input) => {
      const block = requireConfirm(input.confirm);
      if (block) return block;

      const fid = safeInt(input.form_id);
      if (!fid) return err("form_id required");
      const ts = now();

      switch (input.action) {
        case "add": {
          const notif = input.notification_json
            ? JSON.parse(input.notification_json)
            : DEFAULT_NOTIFICATION;
          const notifications = getNotifications(fid);
          notifications.push(notif);
          saveNotifications(fid, notifications);
          return ok(`Notification added to form ${fid}. Total notifications: ${notifications.length}`);
        }

        case "update": {
          if (input.notification_index === undefined) return err("notification_index required");
          if (!input.notification_json) return err("notification_json required");
          const idx = safeInt(input.notification_index);
          const notifications = getNotifications(fid);
          if (idx >= notifications.length) return err(`Index ${idx} out of range. Form has ${notifications.length} notifications.`);
          notifications[idx] = JSON.parse(input.notification_json);
          saveNotifications(fid, notifications);
          return ok(`Notification at index ${idx} updated for form ${fid}.`);
        }

        case "delete": {
          if (input.notification_index === undefined) return err("notification_index required");
          const idx = safeInt(input.notification_index);
          const notifications = getNotifications(fid);
          if (idx >= notifications.length) return err(`Index ${idx} out of range. Form has ${notifications.length} notifications.`);
          const removed = notifications.splice(idx, 1);
          saveNotifications(fid, notifications);
          return ok(`Notification '${removed[0].name || idx}' removed from form ${fid}. Remaining: ${notifications.length}`);
        }

        case "test_trigger": {
          // Create a test submission to trigger notifications
          const response = escSql('{"names":"Test User","email":"test@example.com","subject":"Test","message":"Test trigger submission"}');
          dbWrite(
            `INSERT INTO ${t("fluentform_submissions")} (form_id, serial_number, response, source_url, status, user_id, created_at, updated_at)
             VALUES (${fid}, (SELECT COALESCE(MAX(serial_number), 0) + 1 FROM ${t("fluentform_submissions")} s2 WHERE s2.form_id = ${fid}), '${response}', 'mcp-test-trigger', 'unread', 0, '${ts}', '${ts}')`
          );
          const newSub = dbQuery(`SELECT id, serial_number FROM ${t("fluentform_submissions")} WHERE form_id = ${fid} ORDER BY id DESC LIMIT 1`);
          // Check logs for notification activity
          const logs = dbQuery(`SELECT id, source_type, component, status, title FROM ${t("fluentform_logs")} WHERE parent_source_id = ${fid} ORDER BY id DESC LIMIT 5`);
          return ok(`Test submission created for form ${fid}:\n${newSub}\n\nRecent logs (check for notification status):\n${logs}`);
        }

        default:
          return err(`Unknown action: ${input.action}`);
      }
    }
  );
}
