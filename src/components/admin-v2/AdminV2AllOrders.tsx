"use client";

import React, { useState, useEffect, useMemo } from "react";
import { Button } from "@/components/ui/button";
import { OrderIdShort } from "@/components/ui/OrderIdShort";

import {
  Loader2,
  Search,
  Printer,
  ReceiptText,
  Trash2,
  MapPin,
  Table2,
  CreditCard,
  Clock,
} from "lucide-react";
import { Partner, useAuthStore } from "@/store/authStore";
import useOrderStore, { Order } from "@/store/orderStore";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { printKotAndBill, type PrintDoc } from "@/lib/printOrder";
import { usePOSStore } from "@/store/posStore";
import { EditOrderModal } from "@/components/admin/pos/EditOrderModal";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { format } from "date-fns";
import { getDateOnly } from "@/lib/formatDate";
import { fmtTz, todayLocalDate } from "@/lib/partnerTime";
import {
  ORDER_DATE_PRESETS,
  resolveOrderDateRange,
  addDaysToLocalDate,
  type OrderDatePreset,
} from "@/lib/orderDateFilter";
import {
  groupOrdersBySearch,
  orderCustomerName,
  orderCustomerPhone,
  type OrderSearchGroup,
} from "@/lib/orderSearch";
import { OrderDetails } from "./OrderDetails";
import { PickupOtpBadge } from "./PickupOtpBadge";
import { selfCourierPill } from "@/lib/selfCourier";
import { PaymentMethodChooseV2 } from "./PaymentMethodChooseV2";
import { PasswordProtectionModal } from "./PasswordProtectionModal";
import { isCompletedOrderLockEnabled, isCancelledOrderFrozen, isOrderCompleted } from "@/lib/orderStatus";
import { getOrderTypeLabel, getPaymentDisplayLabel } from "@/lib/orderLabels";
import { AdminV2EditOrder } from "./AdminV2EditOrder";
import { fetchFromHasura } from "@/lib/hasuraClient";
import { getFeatures } from "@/lib/getFeatures";
import { formatPrebookDateLabel, formatPrebookSlotLabel, parsePrebookingSettings } from "@/lib/prebooking";
import { confirmDialog } from "@/components/ui/confirm-dialog";
import { hasInvoiceNo } from "@/lib/invoiceNumber";

export function AdminV2AllOrders() {
  const {
    fetchPartnerOrdersPage,
    deleteOrder,
    updateOrderStatus,
    updateOrderPaymentMethod,
  } = useOrderStore();
  const { setEditOrderModalOpen, setOrder } = usePOSStore();
  const { userData } = useAuthStore();
  const prebookCfg = parsePrebookingSettings((userData as any)?.prebooking_settings);
  // Order times render in the RESTAURANT's timezone, matching admin-v3.
  const tz = (userData as any)?.timezone as string | undefined;
  const [loading, setLoading] = useState(true);
  const [orderType, setOrderType] = useState<string>("all");
  const [orders, setOrders] = useState<Order[]>([]);
  const [filter, setFilter] = useState<string>("all");
  const [sortBy, setSortBy] = useState<string>("newest");
  // Date-period filter. `datePreset` drives the query; the custom YYYY-MM-DD
  // pair is only read when the preset is "custom". Draft vs applied is kept
  // separate so typing a half-finished custom range doesn't refetch per digit.
  const [datePreset, setDatePreset] = useState<OrderDatePreset>("all");
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");
  const [draftStart, setDraftStart] = useState("");
  const [draftEnd, setDraftEnd] = useState("");
  const [dateError, setDateError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const ITEMS_PER_PAGE = 10;
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [orderToPrint, setOrderToPrint] = useState<string | null>(null);
  // Which documents to print once the payment chooser is answered.
  const [pendingPrintDocs, setPendingPrintDocs] = useState<PrintDoc[]>(["bill"]);
  const [editingOrderId, setEditingOrderId] = useState<string | null>(null);
  const editingOrder = orders.find((o) => o.id === editingOrderId) || null;

  const [passwordModalOpen, setPasswordModalOpen] = useState(false);
  const [pendingAction, setPendingAction] = useState<(() => void) | null>(null);
  const [actionDescription, setActionDescription] = useState("");

  /**
   * One page, filtered and counted by the database.
   *
   * This screen used to download the partner's ENTIRE history and then filter,
   * sort and slice ten rows out of it in the browser. For a partner with a
   * couple of thousand orders that response was big enough to be truncated in
   * transit and the screen showed "Failed to load orders" outright; even when
   * it worked it took ~20s to render ten rows. The search box, the filters and
   * the sort are now part of the query.
   */
  const [totalOrders, setTotalOrders] = useState(0);
  // The search box drives a query, so it waits for a pause in typing rather
  // than firing a request per keystroke.
  const [debouncedSearch, setDebouncedSearch] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchQuery), 350);
    return () => clearTimeout(t);
  }, [searchQuery]);

  // Today in the restaurant's timezone — caps the custom date inputs so a
  // future day can't be picked.
  const today = useMemo(() => todayLocalDate(tz), [tz]);
  // The active preset (+ applied custom pair) as UTC instants for the query.
  const { startIso, endIso } = useMemo(() => {
    const r = resolveOrderDateRange(datePreset, tz, { start: customStart, end: customEnd });
    return { startIso: r?.startISO, endIso: r?.endISO };
  }, [datePreset, tz, customStart, customEnd]);

  useEffect(() => {
    const loadOrders = async () => {
      if (userData?.id) {
        setLoading(true);
        setError(null);
        try {
          const page = await fetchPartnerOrdersPage(userData.id, {
            limit: ITEMS_PER_PAGE,
            offset: (currentPage - 1) * ITEMS_PER_PAGE,
            search: debouncedSearch,
            status: filter,
            orderType,
            sortBy,
            startDate: startIso,
            endDate: endIso,
          });
          if (page) {
            setOrders(page.orders);
            setTotalOrders(page.total);
          } else {
            setError("Failed to load orders");
          }
        } catch (error) {
          console.error("Failed to fetch orders:", error);
          setError("Failed to load orders. Please try again.");
          toast.error("Failed to load orders");
        } finally {
          setLoading(false);
        }
      }
    };

    loadOrders();
  }, [
    userData?.id,
    fetchPartnerOrdersPage,
    currentPage,
    debouncedSearch,
    filter,
    orderType,
    sortBy,
    startIso,
    endIso,
  ]);

  useEffect(() => {
    setCurrentPage(1);
  }, [filter, sortBy, debouncedSearch, orderType, startIso, endIso]);

  // Switch preset. Picking "Custom" seeds the inputs with the last 7 days so
  // they're never blank; the range only applies once "Apply" is pressed.
  const selectDatePreset = (key: OrderDatePreset) => {
    setDateError(null);
    if (key === "custom" && (!draftStart || !draftEnd)) {
      setDraftStart(addDaysToLocalDate(today, -6));
      setDraftEnd(today);
    }
    setDatePreset(key);
  };

  const applyCustomDate = () => {
    if (!draftStart || !draftEnd) {
      setDateError("Pick both a start and end date.");
      return;
    }
    setDateError(null);
    setCustomStart(draftStart);
    setCustomEnd(draftEnd);
    setDatePreset("custom");
  };

  const handleDeleteOrder = async (order: Order) => {
    if (order.status === "completed") {
      setPendingAction(() => async () => {
        if (
          await confirmDialog({
            title: "Delete this order?",
            description: "Are you sure you want to delete this order?",
            confirmText: "Delete order",
            destructive: true,
          })
        ) {
          try {
            const success = await deleteOrder(order.id);
            if (success) {
              setOrders((prevOrders) =>
                prevOrders.filter((o) => o.id !== order.id),
              );
              toast.success("Order deleted successfully");
              return true;
            } else {
              toast.error("Failed to delete order");
              return false;
            }
          } catch (error) {
            console.error("Error deleting order:", error);
            toast.error("Failed to delete order");
            return false;
          }
        }
      });
      setActionDescription("delete this completed order");
      setPasswordModalOpen(true);
      return;
    }

    if (
      await confirmDialog({
        title: "Delete this order?",
        description: "Are you sure you want to delete this order?",
        confirmText: "Delete order",
        destructive: true,
      })
    ) {
      try {
        const success = await deleteOrder(order.id);
        if (success) {
          setOrders((prevOrders) =>
            prevOrders.filter((o) => o.id !== order.id),
          );
          toast.success("Order deleted successfully");
          return true;
        } else {
          toast.error("Failed to delete order");
          return false;
        }
      } catch (error) {
        console.error("Error deleting order:", error);
        toast.error("Failed to delete order");
        return false;
      }
    }
  };

  const handleEditOrder = (order: Order) => {
    if (order.status === "completed") {
      // Completed-order lock ON → editing is fully disabled (only cancel is
      // allowed); no password escape. OFF → keep the legacy password-gated edit.
      if (isCompletedOrderLockEnabled(userData)) {
        toast.error(
          "This order is completed and locked — editing is disabled. You can only cancel it.",
        );
        return;
      }
      setPendingAction(() => () => setEditingOrderId(order.id));
      setActionDescription("edit this completed order");
      setPasswordModalOpen(true);
    } else {
      setEditingOrderId(order.id);
    }
  };

  const handleUpdateOrderStatus = async (orderId: string, status: string) => {
    const order = orders.find((o) => o.id === orderId);

    if (!order) return;

    const lockEnabled = isCompletedOrderLockEnabled(userData);

    // Cancelled orders are frozen when the lock is on — no status change at all.
    if (lockEnabled && order.status === "cancelled") {
      toast.error("This order is cancelled and locked. Its status can't be changed.");
      return;
    }

    if (lockEnabled && order.status === "completed") {
      // Locked completed order: cancel is the only allowed action (runs directly,
      // no password); every other transition is blocked.
      if (status !== "cancelled") {
        toast.error("This order is completed and locked. You can only cancel it.");
        return;
      }
      try {
        await updateOrderStatus(orders, orderId, status as any, setOrders);
        toast.success("Order cancelled");
      } catch (error) {
        toast.error("Failed to cancel order");
      }
      return;
    }

    if (order.status === "completed") {
      setPendingAction(() => async () => {
        try {
          await updateOrderStatus(orders, orderId, status as any, setOrders);
          toast.success("Order status updated");
        } catch (error) {
          toast.error("Failed to update status");
        }
      });
      setActionDescription("update status of this completed order");
      setPasswordModalOpen(true);
      return;
    }

    try {
      await updateOrderStatus(orders, orderId, status as any, setOrders);
      toast.success("Order status updated");
    } catch (error) {
      toast.error("Failed to update status");
    }
  };

  // Print entry point for every document combination (bill, KOT, or both).
  const handlePrintDocs = (order: Order, docs: PrintDoc[]) => {
    // Printing NEVER changes the order's status.
    // …except on delivery: nobody at the counter knows the method yet (the
    // rider collects at the door, or it was paid online). It is recorded
    // afterwards from the order's Payment Details card.
    const needsBill = docs.includes("bill");
    const isDelivery =
      order.type === "delivery" ||
      (typeof order.deliveryAddress === "string" && order.deliveryAddress.trim().length > 0);
    if (needsBill && !order.payment_method && !isDelivery) {
      setOrderToPrint(order.id);
      setPendingPrintDocs(docs);
      setPaymentModalOpen(true);
    } else {
      printKotAndBill(order.id, { docs });
    }
  };

  const handlePrintBill = (order: Order) => handlePrintDocs(order, ["bill"]);
  const handlePrintKot = (order: Order) => handlePrintDocs(order, ["kot"]);
  const handlePrintKotAndBill = (order: Order) => handlePrintDocs(order, ["kot", "bill"]);

  // NOT async: the tabs are claimed inside the click and the payment mutation
  // runs in `before`, so awaiting it can't cost us the popup.
  const handlePaymentMethodConfirm = (method: string) => {
    if (orderToPrint) {
      const orderId = orderToPrint;
      setPaymentModalOpen(false);

      // Recording the payment method does not complete the order — this chooser
      // is opened by Print, so completing here would change status on print.
      printKotAndBill(orderId, {
        docs: pendingPrintDocs,
        before: () => updateOrderPaymentMethod(orderId, method, orders, setOrders),
      });
      setOrderToPrint(null);
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case "completed":
        return "bg-green-100 text-green-800";
      case "pending":
        return "bg-yellow-100 text-yellow-800";
      case "cancelled":
        return "bg-red-100 text-red-800";
      case "accepted":
        return "bg-blue-100 text-blue-800";
      case "food_ready":
        return "bg-orange-100 text-orange-800";
      case "dispatched":
        return "bg-purple-100 text-purple-900";
      default:
        return "bg-gray-100 text-gray-800";
    }
  };


  // Already filtered, sorted and paged by Postgres.
  const filteredOrders = orders;
  // Show the Growjet booking column for any partner whose feature_flags string
  // includes growjet_delivery (access=true), regardless of enabled state.
  const partnerFeatures = getFeatures((userData as Partner)?.feature_flags || null);
  const showGrowjetColumn = partnerFeatures.growjet_delivery.access;
  // Sized from the server's count of everything matching the current filters,
  // not from the handful of rows in memory.
  const totalPages = Math.max(1, Math.ceil(totalOrders / ITEMS_PER_PAGE));
  const paginatedOrders = filteredOrders;

  // While searching, group the (server-filtered) page by what matched — order
  // id, customer name, customer phone, else "other" — so a name hit reads
  // differently from a phone hit. keepUnmatched: the server may have matched a
  // field we can't re-derive here, so those rows still show under "Other".
  const isSearching = debouncedSearch.trim().length > 0;
  const searchGroups: OrderSearchGroup[] | null = isSearching
    ? groupOrdersBySearch(paginatedOrders, debouncedSearch.trim(), true)
    : null;

  // Base "Table / Location" text — same fallback the columns already used.
  const locationText = (order: Order) =>
    order.tableName || order.tableNumber || order.deliveryAddress || "N/A";

  // While searching, the location column also surfaces the customer name and
  // phone (no other column shows them), so a name/phone hit is legible in the
  // row it produced. Name, then phone, then the usual table/location line.
  const renderLocationValue = (order: Order) => {
    if (!isSearching) return locationText(order);
    const name = orderCustomerName(order);
    const phone = orderCustomerPhone(order);
    if (!name && !phone) return locationText(order);
    return (
      <div className="flex flex-col gap-0.5">
        {name && <span className="font-semibold">{name}</span>}
        {phone && <span className="text-xs text-muted-foreground">{phone}</span>}
        <span className="text-xs text-muted-foreground">{locationText(order)}</span>
      </div>
    );
  };

  // Render the flat page, or — while searching — the match-grouped sections.
  // `renderHeader` differs between the desktop table (a full-width TableRow) and
  // the mobile cards (a plain div), so each layout passes its own.
  const renderGrouped = (
    renderRow: (order: Order) => React.ReactNode,
    renderHeader: (group: OrderSearchGroup) => React.ReactNode,
  ) => {
    if (!searchGroups) return paginatedOrders.map(renderRow);
    return searchGroups.map((g) => (
      <React.Fragment key={g.type}>
        {renderHeader(g)}
        {g.orders.map(renderRow)}
      </React.Fragment>
    ));
  };

  if (editingOrderId && editingOrder) {
    return (
      <AdminV2EditOrder
        order={editingOrder}
        onBack={() => setEditingOrderId(null)}
      />
    );
  }

  if (selectedOrder) {
    return (
      <>
        <OrderDetails
          order={selectedOrder}
          onBack={() => setSelectedOrder(null)}
          onEdit={() => handleEditOrder(selectedOrder)}
        />
        <PasswordProtectionModal
          isOpen={passwordModalOpen}
          onClose={() => setPasswordModalOpen(false)}
          onSuccess={() => pendingAction?.()}
          actionDescription={actionDescription}
        />
      </>
    );
  }

  return (
    <div className="container mx-auto px-2 sm:px-4 py-4 sm:py-8">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center mb-6 gap-4">
        <h1 className="text-2xl font-bold">All Orders History</h1>

        <div className="flex flex-col w-full md:w-auto gap-3">
          {/* Fixed width so the search bar is the same size here and on the live
              Orders screen, instead of stretching to the filter row's width. */}
          <div className="relative w-full sm:w-[200px]">
            <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search orders..."
              className="pl-9"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          <div className="flex flex-col sm:flex-row gap-3">
            <div className="flex-1 min-w-[150px]">
              <Select value={orderType} onValueChange={setOrderType}>
                <SelectTrigger>
                  <SelectValue placeholder="Order Type" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Types</SelectItem>
                  <SelectItem value="delivery">Delivery</SelectItem>
                  <SelectItem value="table">Table</SelectItem>
                  <SelectItem value="pos">POS</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex-1 min-w-[150px]">
              <Select value={filter} onValueChange={setFilter}>
                <SelectTrigger>
                  <SelectValue placeholder="Filter by status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Statuses</SelectItem>
                  <SelectItem value="pending">Pending</SelectItem>
                  <SelectItem value="accepted">Accepted</SelectItem>
                  <SelectItem value="food_ready">Food Ready</SelectItem>
                  <SelectItem value="dispatched">Dispatched</SelectItem>
                  <SelectItem value="completed">Completed</SelectItem>
                  <SelectItem value="cancelled">Cancelled</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex-1 min-w-[150px]">
              <Select value={sortBy} onValueChange={setSortBy}>
                <SelectTrigger>
                  <SelectValue placeholder="Sort by" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="newest">Newest First</SelectItem>
                  <SelectItem value="oldest">Oldest First</SelectItem>
                  <SelectItem value="highest">Highest Amount</SelectItem>
                  <SelectItem value="lowest">Lowest Amount</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex-1 min-w-[150px]">
              <Select value={datePreset} onValueChange={(v) => selectDatePreset(v as OrderDatePreset)}>
                <SelectTrigger>
                  <Clock className="mr-1.5 h-3.5 w-3.5 text-muted-foreground" />
                  <SelectValue placeholder="Time period" />
                </SelectTrigger>
                <SelectContent>
                  {ORDER_DATE_PRESETS.map((p) => (
                    <SelectItem key={p.key} value={p.key}>
                      {p.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Custom range — only when "Custom" is picked. Nothing applies until
              Apply is pressed, so a half-typed date never fires a query. */}
          {datePreset === "custom" && (
            <div className="flex flex-wrap items-end gap-3 rounded-lg border bg-muted/20 p-3">
              <div className="flex flex-col gap-1">
                <label htmlFor="ord-from" className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  From
                </label>
                <Input
                  id="ord-from"
                  type="date"
                  value={draftStart}
                  max={draftEnd || today}
                  onChange={(e) => setDraftStart(e.target.value)}
                  className="w-[150px]"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="ord-to" className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  To
                </label>
                <Input
                  id="ord-to"
                  type="date"
                  value={draftEnd}
                  min={draftStart || undefined}
                  max={today}
                  onChange={(e) => setDraftEnd(e.target.value)}
                  className="w-[150px]"
                />
              </div>
              <Button size="sm" onClick={applyCustomDate}>
                Apply
              </Button>
              {dateError ? (
                <span className="text-xs text-red-600">{dateError}</span>
              ) : customStart && customEnd ? (
                <span className="text-xs text-muted-foreground">
                  Showing {customStart} → {customEnd}
                </span>
              ) : (
                <span className="text-xs text-muted-foreground">Pick a range and apply.</span>
              )}
            </div>
          )}
        </div>
      </div>

      {loading ? (
        <div className="flex justify-center items-center h-64">
          <Loader2 className="animate-spin h-8 w-8" />
        </div>
      ) : (
        <div className="space-y-4">
          <div className="hidden md:block rounded-md border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="min-w-[110px]">Invoice No</TableHead>
                  <TableHead>Order ID</TableHead>
                  <TableHead>Table / Location</TableHead>
                  <TableHead>Payment method</TableHead>
                  <TableHead>Order type</TableHead>
                  {showGrowjetColumn && <TableHead>Delivery Agent</TableHead>}
                  <TableHead>Order status</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {renderGrouped(
                  (order) => (
                  <TableRow
                    key={order.id}
                    className="cursor-pointer hover:bg-muted/50"
                    onClick={() => setSelectedOrder(order)}
                  >
                    <TableCell className="font-medium">
                      <div className="flex flex-col gap-1">
                        {/* Number beside the timestamp, matching admin-v3 and
                            the live Orders screen. The timestamp sits OUTSIDE
                            the invoice-number check: it used to be inside it,
                            so an order without an invoice number showed no date
                            or time at all. */}
                        <div className="flex w-fit items-center gap-2">
                          {hasInvoiceNo(order.display_id) ? (
                            <Badge className="bg-orange-100 px-2 py-0.5 text-sm font-bold text-orange-800 hover:bg-orange-100">
                              {order.display_id}
                            </Badge>
                          ) : (
                            <OrderIdShort id={order.id} />
                          )}
                          <div className="min-w-0 leading-[1.3]">
                            <div className="whitespace-nowrap text-[12.5px] font-medium text-foreground">
                              {fmtTz(order.createdAt, tz, "D MMM")}
                            </div>
                            <div className="whitespace-nowrap text-[11.5px] font-medium text-muted-foreground">
                              {fmtTz(order.createdAt, tz, "hh:mm A")}
                            </div>
                          </div>
                        </div>
                        <PickupOtpBadge
                          meta={order.delivery_provider_meta}
                          status={order.status}
                        />
                        {/* A courier the CUSTOMER booked — the counter needs to
                            know a stranger is coming without opening the order. */}
                        {(() => {
                          const p = selfCourierPill(order as never);
                          if (!p) return null;
                          return (
                            <Badge
                              variant="outline"
                              className={
                                p.tone === "red"
                                  ? "w-fit border-rose-300 bg-rose-50 text-xs font-semibold text-rose-700"
                                  : p.tone === "amber"
                                    ? "w-fit border-orange-300 bg-orange-50 text-xs font-semibold text-orange-800"
                                    : "w-fit border-gray-300 bg-gray-50 text-xs font-semibold text-gray-600"
                              }
                            >
                              {p.label}
                            </Badge>
                          );
                        })()}
                      </div>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground font-mono">
                      <OrderIdShort id={order.id} />
                    </TableCell>
                    <TableCell>{renderLocationValue(order)}</TableCell>
                    <TableCell>
                      <Badge
                        variant="outline"
                        className="bg-gray-50 text-black dark:text-black"
                      >
                        {getPaymentDisplayLabel(order)}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap items-center gap-1">
                        <Badge variant="secondary" className="uppercase">
                          {getOrderTypeLabel(order)}
                        </Badge>
                        {order.scheduled_date && (
                          <Badge className="bg-blue-100 text-blue-800 hover:bg-blue-100 whitespace-nowrap">
                            {order.booking_persons ? "Table" : "Prebooked"} · {formatPrebookDateLabel(order.scheduled_date)}
                            {order.scheduled_time ? ` · ${formatPrebookSlotLabel(prebookCfg, order.scheduled_date, order.scheduled_time, { dineIn: !!order.booking_persons, to: order.scheduled_time_to })}` : ""}
                          </Badge>
                        )}
                      </div>
                    </TableCell>
                    {showGrowjetColumn && (
                      <TableCell>
                        {order.growjet_order_number ? (
                          <Badge className="bg-green-100 text-green-800">
                            ✓ {order.growjet_order_number}
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="text-muted-foreground">
                            Nil
                          </Badge>
                        )}
                      </TableCell>
                    )}
                    <TableCell onClick={(e) => e.stopPropagation()}>
                      <Select
                        value={order.status}
                        disabled={isCancelledOrderFrozen(order, userData)}
                        onValueChange={(val) =>
                          handleUpdateOrderStatus(order.id, val)
                        }
                      >
                        <SelectTrigger
                          className={`w-[130px] h-8 border-none ${getStatusColor(order.status)}`}
                        >
                          <SelectValue placeholder="Status" />
                        </SelectTrigger>
                        <SelectContent>
                          {isCompletedOrderLockEnabled(userData) && order.status === "completed" ? (
                            <>
                              <SelectItem value="completed">Completed</SelectItem>
                              <SelectItem value="cancelled">Cancelled</SelectItem>
                            </>
                          ) : (
                            <>
                              <SelectItem value="pending">Pending</SelectItem>
                              <SelectItem value="accepted">Accepted</SelectItem>
                              <SelectItem value="food_ready">Food Ready</SelectItem>
                              <SelectItem value="dispatched">Dispatched</SelectItem>
                              <SelectItem value="completed">Completed</SelectItem>
                              <SelectItem value="cancelled">Cancelled</SelectItem>
                            </>
                          )}
                        </SelectContent>
                      </Select>
                    </TableCell>
                    <TableCell className="text-right">
                      <div
                        className="flex items-center justify-end gap-2"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8"
                            >
                              <Printer className="h-4 w-4 text-blue-500" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem
                              onClick={() => handlePrintKot(order)}
                            >
                              Print KOT
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onClick={() => handlePrintBill(order)}
                            >
                              Print Bill
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onClick={() => handlePrintKotAndBill(order)}
                            >
                              Print KOT + Bill
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>

                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8"
                          onClick={() => setSelectedOrder(order)}
                        >
                          <ReceiptText className="h-4 w-4 text-green-500" />
                        </Button>

                        {/* A completed order is a financial record — the sale
                            happened. Deleting it would silently rewrite revenue,
                            so the action is withdrawn once it is done. */}
                        {!isOrderCompleted(order) && (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8"
                            onClick={() => handleDeleteOrder(order)}
                          >
                            <Trash2 className="h-4 w-4 text-red-500" />
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                  ),
                  (g) => (
                    <TableRow key={`head-${g.type}`} className="hover:bg-transparent">
                      <TableCell
                        colSpan={showGrowjetColumn ? 10 : 9}
                        className="bg-muted py-2 text-xs font-bold uppercase tracking-wide text-muted-foreground"
                      >
                        {g.label} · {g.orders.length}
                      </TableCell>
                    </TableRow>
                  ),
                )}
                {paginatedOrders.length === 0 && (
                  <TableRow>
                    <TableCell
                      colSpan={showGrowjetColumn ? 10 : 9}
                      className="text-center py-8 text-muted-foreground"
                    >
                      No orders found
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>

          {/* Mobile Card View */}
          <div className="md:hidden space-y-4">
            {renderGrouped(
              (order) => (
              <Card
                key={order.id}
                className="overflow-hidden cursor-pointer hover:shadow-md transition-shadow"
                onClick={() => setSelectedOrder(order)}
              >
                <CardHeader className="bg-muted/40 p-3">
                  <div className="flex justify-between items-center">
                    <div>
                      <CardTitle className="text-sm font-medium">
                        {hasInvoiceNo(order.display_id)
                          ? `Invoice No: ${order.display_id}-${getDateOnly(order.createdAt)}`
                          : `Order #${order.id.slice(0, 8)}`}
                      </CardTitle>
                      <p className="text-xs text-muted-foreground font-mono mt-0.5">
                        ID: <OrderIdShort id={order.id} prefix />
                      </p>
                    </div>
                    <div onClick={(e) => e.stopPropagation()}>
                      <Select
                        value={order.status}
                        disabled={isCancelledOrderFrozen(order, userData)}
                        onValueChange={(val) =>
                          handleUpdateOrderStatus(order.id, val)
                        }
                      >
                        <SelectTrigger
                          className={`w-[110px] h-7 text-xs border-none ${getStatusColor(order.status)}`}
                        >
                          <SelectValue placeholder="Status" />
                        </SelectTrigger>
                        <SelectContent>
                          {isCompletedOrderLockEnabled(userData) && order.status === "completed" ? (
                            <>
                              <SelectItem value="completed">Completed</SelectItem>
                              <SelectItem value="cancelled">Cancelled</SelectItem>
                            </>
                          ) : (
                            <>
                              <SelectItem value="pending">Pending</SelectItem>
                              <SelectItem value="accepted">Accepted</SelectItem>
                              <SelectItem value="food_ready">Food Ready</SelectItem>
                              <SelectItem value="dispatched">Dispatched</SelectItem>
                              <SelectItem value="completed">Completed</SelectItem>
                              <SelectItem value="cancelled">Cancelled</SelectItem>
                            </>
                          )}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="p-3 space-y-3">
                  <div className="grid grid-cols-2 gap-2 text-sm">
                    <div className="flex items-start gap-2">
                      {order.tableName || order.tableNumber ? (
                        <Table2 className="h-4 w-4 flex-shrink-0 mt-0.5 text-muted-foreground" />
                      ) : (
                        <MapPin className="h-4 w-4 flex-shrink-0 mt-0.5 text-muted-foreground" />
                      )}
                      <span className="font-medium break-words">
                        {renderLocationValue(order)}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 justify-end">
                      <CreditCard className="h-4 w-4 text-muted-foreground" />
                      <span className="capitalize">
                        {getPaymentDisplayLabel(order)}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Clock className="h-4 w-4 text-muted-foreground" />
                      <span>
                        {fmtTz(order.createdAt, tz, "hh:mm A")}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center justify-end gap-1">
                      <Badge variant="outline" className="capitalize text-xs">
                        {getOrderTypeLabel(order)}
                      </Badge>
                      {order.scheduled_date && (
                        <Badge className="bg-blue-100 text-blue-800 hover:bg-blue-100 text-xs whitespace-nowrap">
                          {order.booking_persons ? "Table" : "Prebooked"} · {formatPrebookDateLabel(order.scheduled_date)}
                          {order.scheduled_time ? ` · ${formatPrebookSlotLabel(prebookCfg, order.scheduled_date, order.scheduled_time, { dineIn: !!order.booking_persons, to: order.scheduled_time_to })}` : ""}
                        </Badge>
                      )}
                    </div>
                  </div>
                  {showGrowjetColumn && (
                    <div className="flex items-center gap-2">
                      {order.growjet_order_number ? (
                        <Badge className="bg-green-100 text-green-800 text-xs">
                          Growjet ✓ {order.growjet_order_number}
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="text-muted-foreground text-xs">
                          Growjet: Nil
                        </Badge>
                      )}
                    </div>
                  )}
                  <PickupOtpBadge
                    meta={order.delivery_provider_meta}
                    status={order.status}
                  />
                </CardContent>
                <CardFooter
                  className="bg-muted/10 p-2 flex justify-between border-t"
                  onClick={(e) => e.stopPropagation()}
                >
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="sm" className="h-8">
                        <Printer className="h-4 w-4 mr-2" /> Print
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start">
                      <DropdownMenuItem
                        onClick={() => handlePrintKot(order)}
                      >
                        Print KOT
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => handlePrintBill(order)}>
                        Print Bill
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => handlePrintKotAndBill(order)}>
                        Print KOT + Bill
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>

                  <div className="flex gap-1">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 text-green-600"
                      onClick={() => setSelectedOrder(order)}
                    >
                      <ReceiptText className="h-4 w-4" />
                    </Button>
                    {!isOrderCompleted(order) && (
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 text-red-500"
                        onClick={() => handleDeleteOrder(order)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                </CardFooter>
              </Card>
              ),
              (g) => (
                <div
                  key={`mhead-${g.type}`}
                  className="rounded-md bg-muted px-3 py-1.5 text-xs font-bold uppercase tracking-wide text-muted-foreground"
                >
                  {g.label} · {g.orders.length}
                </div>
              ),
            )}
            {paginatedOrders.length === 0 && (
              <div className="text-center py-8 text-muted-foreground">
                No orders found
              </div>
            )}
          </div>

          {/* Pagination Controls */}
          {totalPages > 1 && (
            <div className="flex items-center justify-end space-x-2 py-4">
              <div className="text-sm text-muted-foreground mr-4">
                Page {currentPage} of {totalPages}
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setCurrentPage((prev) => Math.max(prev - 1, 1))}
                disabled={currentPage === 1}
              >
                Previous
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  setCurrentPage((prev) => Math.min(prev + 1, totalPages))
                }
                disabled={currentPage === totalPages}
              >
                Next
              </Button>
            </div>
          )}
        </div>
      )}

      <EditOrderModal />
      <PaymentMethodChooseV2
        isOpen={paymentModalOpen}
        onClose={() => setPaymentModalOpen(false)}
        onConfirm={handlePaymentMethodConfirm}
      />

      <PasswordProtectionModal
        isOpen={passwordModalOpen}
        onClose={() => setPasswordModalOpen(false)}
        onSuccess={() => pendingAction?.()}
        actionDescription={actionDescription}
      />
    </div>
  );
}
