import { z, ok, err, dbQuery, t, safeInt, escSql, safeIdentifier, wpCli, escShellArg } from "../../wp.js";
import { requireConfirm, dbWrite, now } from "../../shared.js";

export function register(server) {
  server.tool(
    "fcom_post_create",
    "Create a FluentCommunity feed post via REST API (fires hooks, processes media embeds).",
    {
      space_slug: z.string().describe("Space slug to post in (e.g. 'start-here')"),
      message: z.string().describe("Post message/content"),
      media_url: z.string().optional().describe("Optional oembed URL (YouTube, Vimeo, etc.)"),
      media_provider: z.string().optional().describe("Media provider: youtube, vimeo, etc."),
      confirm: z.boolean().describe("Must be true to execute write operation"),
    },
    async (input) => {
      const block = requireConfirm(input.confirm);
      if (block) return block;

      if (!input.message?.trim()) return err("message is required");
      if (!input.space_slug?.trim()) return err("space_slug is required");

      const slug = safeIdentifier(input.space_slug);
      const message = escSql(input.message);

      let mediaParams = "";
      if (input.media_url) {
        const url = escSql(input.media_url);
        const provider = input.media_provider ? escSql(input.media_provider) : "youtube";
        mediaParams = `
          $request->set_param('media', [
            'type' => 'oembed',
            'url' => '${url}',
            'player' => 'fluent_player',
            'provider' => '${provider}',
            'content_type' => 'video',
          ]);
        `;
      }

      const phpCode = `
        wp_set_current_user(1);
        $ob_level = ob_get_level();
        $request = new WP_REST_Request('POST', '/fluent-community/v2/feeds');
        $request->set_param('space', '${slug}');
        $request->set_param('message', '${message}');
        ${mediaParams}
        ob_start();
        $response = rest_do_request($request);
        while (ob_get_level() > $ob_level) { ob_end_clean(); }
        $data = $response->get_data();
        $feed = isset($data['feed']) ? $data['feed'] : null;
        echo json_encode([
          'status' => $response->get_status(),
          'id' => $feed ? $feed['id'] : null,
          'title' => $feed ? ($feed['title'] ?: $feed['slug']) : null,
          'permalink' => $feed ? ($feed['permalink'] ?? '') : null,
          'message' => $data['message'] ?? ($data['data']['message'] ?? ''),
        ]);
      `.trim().replace(/\n\s*/g, " ");

      const result = wpCli(`eval ${escShellArg(phpCode)}`);
      try {
        const parsed = JSON.parse(result);
        if (parsed.status >= 400) {
          return err(`Create failed (${parsed.status}): ${parsed.message || JSON.stringify(parsed)}`);
        }
        return ok(`Post created: id=${parsed.id}, slug=${parsed.title}, permalink=${parsed.permalink}`);
      } catch {
        return ok(`Post create result: ${result}`);
      }
    }
  );

  server.tool(
    "fcom_post_write",
    "Write to FluentCommunity posts: update status or delete feeds/posts via REST API (fires hooks, cleans up media/notifications).",
    {
      action: z.enum(["update_status", "delete"]),
      post_id: z.coerce.number().describe("Post ID"),
      status: z.string().optional().describe("Post status: published, pending, draft, reported, trashed"),
      confirm: z.boolean().describe("Must be true to execute write operation"),
    },
    async (input) => {
      const block = requireConfirm(input.confirm);
      if (block) return block;

      const postId = safeInt(input.post_id);
      if (!postId) return err("Invalid post_id");

      switch (input.action) {
        case "update_status": {
          if (!input.status) return err("status is required");
          const status = safeIdentifier(input.status);
          const ts = now();
          dbWrite(
            `UPDATE ${t("fcom_posts")} SET status = '${escSql(status)}', updated_at = '${ts}' WHERE id = ${postId}`
          );
          const result = dbQuery(
            `SELECT id, title, status, updated_at FROM ${t("fcom_posts")} WHERE id = ${postId}`
          );
          return ok(`Post status updated:\n${result}`);
        }

        case "delete": {
          // Use REST API so model hooks fire (media cleanup, notifications, etc.)
          const phpCode = `
            wp_set_current_user(1);
            $ob_level = ob_get_level();
            $request = new WP_REST_Request('DELETE', '/fluent-community/v2/feeds/${postId}');
            ob_start();
            $response = rest_do_request($request);
            while (ob_get_level() > $ob_level) { ob_end_clean(); }
            $data = $response->get_data();
            echo json_encode(['status' => $response->get_status(), 'data' => $data]);
          `.trim().replace(/\n\s*/g, " ");

          const result = wpCli(`eval ${escShellArg(phpCode)}`);
          try {
            const parsed = JSON.parse(result);
            if (parsed.status >= 400) {
              return err(`Delete failed (${parsed.status}): ${parsed.data?.message || JSON.stringify(parsed.data)}`);
            }
            return ok(`Feed ${postId} deleted via REST API: ${parsed.data?.message || "success"}`);
          } catch {
            return ok(`Feed ${postId} delete result: ${result}`);
          }
        }

        default:
          return err(`Unknown action: ${input.action}`);
      }
    }
  );
}
