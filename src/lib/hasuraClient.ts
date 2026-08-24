import { GraphQLClient } from "graphql-request";
import { isNetworkError } from "@/lib/orderErrors";

export const client = new GraphQLClient(
  process.env.NEXT_PUBLIC_HASURA_GRAPHQL_ENDPOINT as string,
  {
    headers: {
      "x-hasura-admin-secret": process.env
        .NEXT_PUBLIC_HASURA_GRAPHQL_ADMIN_SECRET as string,
    },
  }
);
// const client = new GraphQLClient(process.env.HASURA_GRAPHQL_ENDPOINT as string, {
//   headers: {
//     'x-hasura-admin-secret': process.env.HASURA_GRAPHQL_ADMIN_SECRET as string,
//   },
// });

// HASURA_GRAPHQL_ENDPOINT=https://curious-ferret-93.hasura.app/v1/graphql
// HASURA_GRAPHQL_ADMIN_SECRET=grK3WUtZW9mXGtYtjEqU44QfmFkWOMga9qQoa1uBvR03n7DXLkTodHH9cWDcN6cn

export interface FetchFromHasuraOptions {
  /**
   * Don't console.error when the request fails. The promise still REJECTS —
   * this only suppresses the log line, never the error itself.
   *
   * For calls where a failure is an expected, handled outcome rather than a
   * fault. The motivating case: the WhatsApp flow engine claims each inbound
   * message id by inserting a row, and relies on a unique-index violation to
   * detect "already processed" (src/lib/whatsappFlow/engine.ts). The violation
   * IS the idempotency guard working, but it was logged as an error on every
   * Meta webhook redelivery — an alarm that fires when everything is fine
   * teaches people to ignore alarms.
   *
   * Do NOT use this to hide failures you have not actually handled.
   */
  quiet?: boolean;

  /**
   * How many times to re-send after a NETWORK-level failure (the request never
   * reached Hasura, or its response never came back).
   *
   * Reads default to `DEFAULT_READ_RETRIES`; mutations default to 0 because a
   * re-send can duplicate a write. Set this explicitly on a mutation only when
   * repeating it is provably harmless — e.g. an insert that supplies its own
   * primary key, so the duplicate is rejected by the database rather than
   * silently creating a second row.
   */
  retry?: number;
}

/** Two extra tries, ~0.4s then ~1.2s apart — under the patience of someone tapping "Place Order". */
const DEFAULT_READ_RETRIES = 2;
const RETRY_BACKOFF_MS = [400, 1200];

/** A mutation, as opposed to a query or subscription. Retrying is not free. */
function isMutation(document: string): boolean {
  // Strip leading comments/whitespace, then look at the first keyword. An
  // anonymous `{ ... }` shorthand document is a query.
  const head = document.replace(/^\s*(#[^\n]*\n\s*)*/, "").slice(0, 20).toLowerCase();
  return head.startsWith("mutation");
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function fetchFromHasura(
  query: string,
  variables?: Record<string, unknown>,
  options?: FetchFromHasuraOptions
): Promise<any> {
  // Reads are safe to repeat, so they get retried by default: on a phone, a
  // single dropped request is the common case, not the exceptional one, and it
  // used to surface to the customer as "Failed to fetch". Writes are not safe
  // to repeat blindly — a caller that knows its mutation is idempotent (the
  // order insert supplies its own primary key) opts in with `retry`.
  const attempts =
    options?.retry ?? (isMutation(query) ? 0 : DEFAULT_READ_RETRIES);

  const run = async (attempt: number): Promise<any> => {
    try {
      const result = await client.request(query, variables);
      if (process.env.NEXT_PUBLIC_ENV === "dev") {
        console.log("Hasura response: ", result);
      }
      return result;
    } catch (error: any) {
      // Only the transport is worth retrying. A GraphQL error (bad field,
      // permission denied, constraint violation) carries a `response` and will
      // fail identically every time.
      if (attempt < attempts && isNetworkError(error)) {
        await sleep(RETRY_BACKOFF_MS[attempt] ?? 1500);
        return run(attempt + 1);
      }
      if (!options?.quiet) {
        console.error("Error from Hasura: ", error);
      }
      throw error;
    }
  };

  return run(0);
}
