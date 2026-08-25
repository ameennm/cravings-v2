import { addMenu } from "@/api/menu";
import { fetchFromHasura } from "@/lib/hasuraClient";

/**
 * Insert menu rows a batch at a time instead of all in one mutation.
 *
 * ── Why ──────────────────────────────────────────────────────────────────────
 *
 * Signing a partner up from Google sent their whole extracted menu as ONE
 * `insert_menu` — 49 items for Ammamma — and Hasura answered HTTP 500 with an
 * empty body. Not a rejection: a bad row or a broken constraint comes back 200
 * with an `errors` array, and every one of those 49 rows was valid (all 49
 * category_ids existed and belonged to the partner). The signup died three
 * times in a row, each attempt leaving behind a partner with its categories and
 * an empty menu.
 *
 * What the failure tracks is SIZE, not content. Menu inserts were working
 * throughout — every successful one that day was 1–5 rows. It is the same shape
 * as the truncation this Hasura instance shows on large reads: small payloads
 * fine, large ones fail. Whatever the server-side cause, the fix available to
 * us is to stop sending payloads that big.
 *
 * 20 matches the batch size the superadmin bulk-upload path has always used
 * against this same mutation without trouble.
 *
 * ── Partial failure ──────────────────────────────────────────────────────────
 *
 * Batches are sequential and NOT wrapped in a transaction — Hasura has no
 * cross-request transaction to join. So a failure midway leaves the earlier
 * batches inserted. That is deliberate: a partner whose menu is 40 of 49 items
 * can be topped up, whereas the previous behaviour gave them zero and no
 * indication which part failed. The error is rethrown with the batch number so
 * the caller knows where it stopped.
 */
export const MENU_INSERT_BATCH_SIZE = 20;

export async function insertMenuInChunks(
  items: Record<string, unknown>[],
  batchSize: number = MENU_INSERT_BATCH_SIZE,
): Promise<{ inserted: number }> {
  if (!items.length) return { inserted: 0 };

  let inserted = 0;
  for (let i = 0; i < items.length; i += batchSize) {
    const batch = items.slice(i, i + batchSize);
    const batchNo = Math.floor(i / batchSize) + 1;
    try {
      await fetchFromHasura(addMenu, { menu: batch });
      inserted += batch.length;
    } catch (e) {
      // Say how far it got — the rows before this batch ARE in the database,
      // and a caller that reports "menu import failed" without that number
      // sends someone hunting for a menu that is partly there.
      const total = Math.ceil(items.length / batchSize);
      console.error(
        `[menu insert] batch ${batchNo}/${total} failed after ${inserted}/${items.length} rows:`,
        e,
      );
      throw e;
    }
  }
  return { inserted };
}
