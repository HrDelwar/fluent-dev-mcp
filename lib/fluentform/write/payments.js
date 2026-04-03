import { dbQuery, t, z, ok, err, escSql, safeInt, safeIdentifier } from "../../wp.js";
import { requireConfirm, dbWrite, now } from "../../shared.js";

export function register(server) {
  server.tool(
    "ff_payment_write",
    "Write FluentForm payments: create/update transactions, create/update subscriptions, simulate webhook flow.",
    {
      action: z.enum([
        "create_transaction",
        "update_transaction",
        "create_subscription",
        "update_subscription",
        "simulate_webhook",
      ]),
      form_id: z.coerce.number().optional().describe("Form ID"),
      submission_id: z.coerce.number().optional().describe("Submission ID"),
      transaction_id: z.coerce.number().optional().describe("Transaction ID (for update)"),
      subscription_id: z.coerce.number().optional().describe("Subscription ID (for update)"),
      payment_method: z.string().optional().describe("Payment gateway: stripe, paypal, mollie, razorpay, paystack, square"),
      amount: z.coerce.number().optional().describe("Payment amount in cents or float"),
      charge_id: z.string().optional().describe("Gateway charge/transaction ID"),
      status: z.string().optional().describe("Status: paid, failed, refunded, pending (transactions) or active, cancelled, failed, expired, pending (subscriptions)"),
      recurring_amount: z.coerce.number().optional().describe("Recurring payment amount"),
      billing_interval: z.string().optional().describe("Billing cycle: daily, weekly, monthly, yearly"),
      confirm: z.boolean().describe("Must be true to execute write operation"),
    },
    async (input) => {
      const block = requireConfirm(input.confirm);
      if (block) return block;

      const fid = input.form_id ? safeInt(input.form_id) : 0;
      const sid = input.submission_id ? safeInt(input.submission_id) : null;
      const tid = input.transaction_id ? safeInt(input.transaction_id) : null;
      const subid = input.subscription_id ? safeInt(input.subscription_id) : null;
      const ts = now();

      switch (input.action) {
        case "create_transaction": {
          if (!sid) return err("submission_id required");
          const method = escSql(input.payment_method || "stripe");
          const amount = input.amount || 0;
          const chargeId = escSql(input.charge_id || `test_ch_${Date.now()}`);
          const st = safeIdentifier(input.status || "paid");
          dbWrite(
            `INSERT INTO ${t("fluentform_transactions")} (submission_id, form_id, transaction_type, payment_method, charge_id, payment_total, status, currency, created_at, updated_at)
             VALUES (${sid}, ${fid}, 'onetime', '${method}', '${chargeId}', ${amount}, '${st}', 'USD', '${ts}', '${ts}')`
          );
          // Sync submission payment status
          dbWrite(`UPDATE ${t("fluentform_submissions")} SET payment_status = '${st}', payment_total = ${amount}, payment_method = '${method}', updated_at = '${ts}' WHERE id = ${sid}`);
          return ok(`Transaction created:\n${dbQuery(`SELECT id, submission_id, charge_id, payment_total, status FROM ${t("fluentform_transactions")} ORDER BY id DESC LIMIT 1`)}`);
        }

        case "update_transaction": {
          if (!tid) return err("transaction_id required");
          if (!input.status) return err("status required (paid, failed, refunded, pending)");
          const st = safeIdentifier(input.status);
          dbWrite(`UPDATE ${t("fluentform_transactions")} SET status = '${st}', updated_at = '${ts}' WHERE id = ${tid}`);
          // Sync submission payment_status
          const subRow = dbQuery(`SELECT submission_id FROM ${t("fluentform_transactions")} WHERE id = ${tid}`);
          const subMatch = subRow.match(/(\d+)/);
          if (subMatch) {
            dbWrite(`UPDATE ${t("fluentform_submissions")} SET payment_status = '${st}', updated_at = '${ts}' WHERE id = ${subMatch[1]}`);
          }
          return ok(`Transaction ${tid} status updated to: ${st}`);
        }

        case "create_subscription": {
          if (!sid) return err("submission_id required");
          const method = escSql(input.payment_method || "stripe");
          const amount = input.recurring_amount || 0;
          const interval = safeIdentifier(input.billing_interval || "monthly");
          const st = safeIdentifier(input.status || "active");
          dbWrite(
            `INSERT INTO ${t("fluentform_subscriptions")} (submission_id, form_id, payment_method, recurring_amount, bill_times, bill_count, billing_interval, status, created_at, updated_at)
             VALUES (${sid}, ${fid}, '${method}', ${amount}, 0, 0, '${interval}', '${st}', '${ts}', '${ts}')`
          );
          return ok(`Subscription created:\n${dbQuery(`SELECT id, submission_id, recurring_amount, billing_interval, status FROM ${t("fluentform_subscriptions")} ORDER BY id DESC LIMIT 1`)}`);
        }

        case "update_subscription": {
          if (!subid) return err("subscription_id required");
          if (!input.status) return err("status required (active, cancelled, failed, expired, pending)");
          dbWrite(`UPDATE ${t("fluentform_subscriptions")} SET status = '${safeIdentifier(input.status)}', updated_at = '${ts}' WHERE id = ${subid}`);
          return ok(`Subscription ${subid} status updated to: ${input.status}`);
        }

        case "simulate_webhook": {
          if (!sid) return err("submission_id required");
          const method = escSql(input.payment_method || "stripe");
          const amount = input.amount || 0;
          const chargeId = escSql(input.charge_id || `test_wh_${Date.now()}`);
          const st = safeIdentifier(input.status || "paid");

          // 1. Create transaction
          dbWrite(
            `INSERT INTO ${t("fluentform_transactions")} (submission_id, form_id, transaction_type, payment_method, charge_id, payment_total, status, currency, created_at, updated_at)
             VALUES (${sid}, ${fid}, 'onetime', '${method}', '${chargeId}', ${amount}, '${st}', 'USD', '${ts}', '${ts}')`
          );

          // 2. Update submission payment status
          dbWrite(`UPDATE ${t("fluentform_submissions")} SET payment_status = '${st}', payment_total = ${amount}, payment_method = '${method}', updated_at = '${ts}' WHERE id = ${sid}`);

          // 3. Insert log entry
          const logTitle = escSql(`Webhook: ${method} payment ${st} for $${amount}`);
          dbWrite(
            `INSERT INTO ${t("fluentform_logs")} (parent_source_id, source_type, source_id, component, status, title, description, created_at)
             VALUES (${fid}, 'submission_item', ${sid}, 'Payment', '${st}', '${logTitle}', '${escSql(`Simulated ${method} webhook. Charge: ${chargeId}`)}', '${ts}')`
          );

          const txn = dbQuery(`SELECT id, charge_id, payment_total, status FROM ${t("fluentform_transactions")} ORDER BY id DESC LIMIT 1`);
          return ok(`Webhook simulated for submission ${sid}:\n- Transaction created\n- Submission payment_status synced to '${st}'\n- Log entry inserted\n\nTransaction:\n${txn}`);
        }

        default:
          return err(`Unknown action: ${input.action}`);
      }
    }
  );
}
