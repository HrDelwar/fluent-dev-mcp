import { runPhp, t, z, ok, err, safeInt } from "../../wp.js";
import { requireConfirm, dbWrite } from "../../shared.js";

export function register(server) {
  server.tool(
    "fcrm_webhook_write",
    "Create or delete FluentCRM incoming-contact webhooks. 'create' returns the public webhook URL (?fluentcrm=1&route=contact&hash=…) used by external FluentForms sites to push contacts.",
    {
      action: z.enum(["create", "delete"]),
      name: z.string().optional().describe("Webhook display name (create)"),
      lists: z.array(z.coerce.number()).optional().describe("Default list IDs to attach (create). Used when payload omits 'lists'."),
      tags: z.array(z.coerce.number()).optional().describe("Default tag IDs to attach (create). Used when payload omits 'tags'."),
      status: z.enum(["subscribed", "pending", "unsubscribed"]).optional().describe("Default subscriber status (create). 'pending' triggers double opt-in."),
      companies: z.array(z.coerce.number()).optional().describe("Default company IDs (create, optional)"),
      webhook_id: z.coerce.number().optional().describe("Webhook ID to delete"),
      confirm: z.boolean().describe("Must be true to execute write operation"),
    },
    async (input) => {
      const block = requireConfirm(input.confirm);
      if (block) return block;

      switch (input.action) {
        case "create": {
          const payload = {
            name: input.name || "External Webhook",
            lists: (input.lists || []).map((n) => safeInt(n)).filter(Boolean),
            tags: (input.tags || []).map((n) => safeInt(n)).filter(Boolean),
            status: input.status || "subscribed",
          };
          if (input.companies && input.companies.length) {
            payload.companies = input.companies.map((n) => safeInt(n)).filter(Boolean);
          }

          const b64 = Buffer.from(JSON.stringify(payload)).toString("base64");
          const code = `
            $data = json_decode(base64_decode('${b64}'), true);
            $w = (new \\FluentCrm\\App\\Models\\Webhook)->store($data);
            echo json_encode([
              'id'     => $w->id,
              'key'    => $w->key,
              'url'    => isset($w->value['url']) ? $w->value['url'] : '',
              'name'   => isset($w->value['name']) ? $w->value['name'] : '',
              'lists'  => isset($w->value['lists']) ? $w->value['lists'] : [],
              'tags'   => isset($w->value['tags']) ? $w->value['tags'] : [],
              'status' => isset($w->value['status']) ? $w->value['status'] : '',
            ], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES);
          `;
          return ok(runPhp(code));
        }

        case "delete": {
          const id = input.webhook_id ? safeInt(input.webhook_id) : 0;
          if (!id) return err("webhook_id required");
          dbWrite(`DELETE FROM ${t("fc_meta")} WHERE id = ${id} AND object_type = 'webhook'`);
          return ok(`Webhook ${id} deleted.`);
        }

        default:
          return err(`Unknown action: ${input.action}`);
      }
    }
  );
}
