import { create } from "zustand";
import { Order } from "./orderStore";

/**
 * The live (last-24h) order feed, shared by admin-v2, admin-v3 and the legacy
 * dashboard. OrderSubscriptionManager is its ONLY writer.
 *
 * Deliberately NOT persisted. Everything here is server state that the manager
 * re-subscribes to on mount, and writing it to localStorage caused three bugs:
 *
 *  - Another restaurant's orders on screen. Switching accounts signs out first,
 *    which clears localStorage — but this store lives in memory and survives
 *    that, and any set() before the switcher's reload wrote the OLD partner's
 *    orders straight back to disk. The reload then rehydrated them under the
 *    new partner's name.
 *  - "No orders found" while live orders existed, because `currentPage`
 *    survived a reload and the offset landed past the end of a now-shorter
 *    24h window. resetPagination() existed for this and was never called.
 *  - No loading spinner, because `loading: false` was persisted and setLoading
 *    below only ever turns loading OFF.
 *
 * safeStorage.ts already treats this key as free to discard ("the dashboard
 * order list re-subscribes on mount"), which is exactly the point.
 */
interface OrderSubscriptionState {
  orders: Order[];
  /**
   * Whose orders these are. The feed is keyed to one partner, and an account
   * switch is a client-side sign-in — so without this the previous partner's
   * rows stay on screen until the new subscription's first message lands, and
   * for good if it never does.
   */
  partnerId: string | null;
  loading: boolean;
  totalCount: number;
  currentPage: number;
  limit: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;

  setOrders: (orders: Order[]) => void;
  removeOrder: (orderId: string) => void;
  setLoading: (loading: boolean) => void;
  setTotalCount: (count: number) => void;
  setCurrentPage: (page: number) => void;
  nextPage: () => void;
  previousPage: () => void;
  resetPagination: () => void;
  /** Drop everything and wait for `partnerId`'s own feed. No-op if unchanged. */
  resetForPartner: (partnerId: string) => void;
}

export const useOrderSubscriptionStore = create<OrderSubscriptionState>()(
  (set, get) => ({
    orders: [],
    partnerId: null,
    loading: true,
    totalCount: 0,
    currentPage: 1,
    limit: 10,
    hasNextPage: false,
    hasPreviousPage: false,

    setOrders: (orders) => set({ orders }),
    removeOrder: (orderId) =>
      set((state) => ({
        orders: state.orders.filter((order) => order.id !== orderId),
      })),
    setLoading: (loading) => {
      // Only ever turns loading OFF. The feed re-subscribes every minute to keep
      // its 24h window current, and without this each one would flash a spinner
      // over a list that is already correct. resetForPartner sets it back to
      // true directly, which is the one case where a spinner is right.
      const stateLoading = get().loading;
      if (!stateLoading) return;
      set({ loading });
    },
    setTotalCount: (totalCount) => {
      const { limit } = get();
      // Clamp to a page that still exists. The count and the feed are separate
      // subscriptions over a SLIDING 24h window, so the last page can disappear
      // under a partner who is standing on it — and an offset past the end
      // returns nothing, showing "No orders found" while live orders sit on
      // page 1.
      const lastPage = Math.max(1, Math.ceil(totalCount / limit));
      const currentPage = Math.min(get().currentPage, lastPage);
      set({
        totalCount,
        currentPage,
        hasNextPage: currentPage * limit < totalCount,
        hasPreviousPage: currentPage > 1,
      });
    },
    setCurrentPage: (currentPage) => {
      const { totalCount, limit } = get();
      const hasNextPage = currentPage * limit < totalCount;
      const hasPreviousPage = currentPage > 1;
      set({ currentPage, hasNextPage, hasPreviousPage });
    },
    nextPage: () => {
      const { currentPage, totalCount, limit } = get();
      if (currentPage * limit < totalCount) {
        const newPage = currentPage + 1;
        const hasNextPage = newPage * limit < totalCount;
        const hasPreviousPage = newPage > 1;
        set({
          currentPage: newPage,
          hasNextPage,
          hasPreviousPage,
          loading: true
        });
      }
    },
    previousPage: () => {
      const { currentPage, totalCount, limit } = get();
      if (currentPage > 1) {
        const newPage = currentPage - 1;
        const hasNextPage = newPage * limit < totalCount;
        const hasPreviousPage = newPage > 1;
        set({
          currentPage: newPage,
          hasNextPage,
          hasPreviousPage,
          loading: true
        });
      }
    },
    resetPagination: () => {
      set({
        currentPage: 1,
        hasNextPage: false,
        hasPreviousPage: false,
        loading: true
      });
    },
    resetForPartner: (partnerId) => {
      if (get().partnerId === partnerId) return;
      set({
        partnerId,
        orders: [],
        totalCount: 0,
        currentPage: 1,
        hasNextPage: false,
        hasPreviousPage: false,
        loading: true,
      });
    },
  })
);
