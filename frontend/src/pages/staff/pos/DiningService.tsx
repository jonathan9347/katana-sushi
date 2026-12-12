import { useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Printer } from "lucide-react";
import { Dialog } from "../../../components/ui/dialog";
import UnlimitedTimer from "../../../components/pos/UnlimitedTimer";
import { usePosCart, type PosCartKey } from "./store";
import { api } from "../../../lib/api";
import { runIdempotentRequest } from "../../../lib/safeApiRequest";
import { usePosProductsQuery } from "./posQueries";
import { useToast } from "../../../hooks/useToast";
import { formatDateTime, humanizeEnum, shortRef } from "../../../lib/display";
import type { KitchenStation } from "../../../lib/kitchenStation";
import { getPrintProfile } from "../../../print/printConfig";
import { renderOrderSlipPages, renderPaidReceipt } from "../../../print/receiptTemplates";
import { printReceiptDocument } from "./printLayout";
import { blurPosInputOnEnter } from "./posInputKeyboard";

type Guest = {
  id: string;
  guest_number: number;
};

type TicketItem = {
  id: string;
  name_snapshot: string;
  quantity: number;
};

type KitchenOrder = {
  id: string;
  order_number: string;
  order_type: "ala_carte" | "unlimited";
  status: "committed" | "reserved" | "prepared" | "ready" | "released" | "cancelled";
  created_at: string;
  dining_session: { table: { table_number: number } };
  items: TicketItem[];
};

export type CommittedDiningOrder = {
  id: string;
  dining_session_id: string;
  order_number: string;
  table_number_snapshot: number | null;
  created_at: string;
  customer_name?: string | null;
  items: Array<{
    id: string;
    name_snapshot: string;
    quantity: number;
    unit_price: number | string;
    total_price: number | string;
    notes?: string | null;
    kitchen_station?: KitchenStation | null;
    selling_product?: { kitchen_station?: KitchenStation | null } | null;
  }>;
};

const ORDER_PRINT_METADATA_STORAGE_KEY = "katana_last_order_print_metadata";

export function saveOrderSlipPrintMetadata(
  orderId: string,
  metadata: { roundNumber?: number | null; guestsAdded?: number | null } = {}
) {
  localStorage.setItem(
    ORDER_PRINT_METADATA_STORAGE_KEY,
    `${orderId}|${metadata.roundNumber ?? ""}|${metadata.guestsAdded ?? ""}`
  );
}

function getOrderSlipPrintMetadata(orderId: string) {
  const [storedOrderId, roundValue, guestsValue] = (localStorage.getItem(ORDER_PRINT_METADATA_STORAGE_KEY) ?? "").split("|");
  if (storedOrderId !== orderId) return {};
  const roundNumber = Number(roundValue);
  const guestsAdded = Number(guestsValue);
  return {
    ...(Number.isInteger(roundNumber) && roundNumber > 0 ? { roundNumber } : {}),
    ...(Number.isInteger(guestsAdded) && guestsAdded > 0 ? { guestsAdded } : {})
  };
}

function currentCashierName() {
  try {
    const user = JSON.parse(localStorage.getItem("katana_user") ?? "{}") as { name?: unknown };
    return typeof user.name === "string" && user.name.trim() ? user.name.trim() : "Cashier";
  } catch {
    return "Cashier";
  }
}

type ReviewedOrder = {
  sessionId: string;
  tableNumber: number;
  orderType: "ala_carte" | "unlimited";
  unlimitedSessionId?: string;
  idempotencyKey: string;
  items: Array<{
    productId: string;
    name: string;
    quantity: number;
    expectedUnitPrice: number;
  }>;
};

type UnlimitedSession = {
  id: string;
  pax_count: number;
  price_per_pax: number;
  status: string;
  ends_at: string;
  first_round_at: string | null;
  extensions: Array<{ minutes: number; created_at: string }>;
  rounds?: Array<{ round_number: number; pax_count: number | null }>;
};

type UnlimitedSettings = {
  price_per_person: number;
  extension_minutes: number;
};

type DiningSession = {
  id: string;
  status: string;
  table_id: string;
  table: { id: string; table_number: number; capacity: number };
  guests: Guest[];
  orders: KitchenOrder[];
  unlimited_sessions: UnlimitedSession[];
};

type DiningTable = {
  id: string;
  table_number: number;
  capacity: number;
  combined_capacity?: number;
  combined_table_numbers?: number[];
  status: string;
  linked_to_table_id: string | null;
  unavailable_reason: string | null;
  active_session: {
    id: string;
    display_order_id?: string;
    bill_printed_at?: string | null;
    bill_printed_guest_count?: number | null;
    bill_printed_senior_pwd_count?: number | null;
    guests: Array<{ id: string }>;
    orders?: Array<{ order_type: string; items: Array<{ unit_price: number }> }>;
    unlimited_sessions?: Array<{ status: string }>;
  } | null;
};

type TableAvailabilitySelection = {
  table: DiningTable;
  status: "available" | "unavailable";
};

type UpcomingReservation = {
  id: string;
  time: string;
  customer_name: string;
  party_size: number;
  table_numbers: number[];
  temporary_table_numbers: number[];
  state: "upcoming" | "arrived" | "late";
};

type PosProduct = {
  id: string;
  name: string;
  category: string;
  price: string | number;
  is_available: boolean;
  is_included: boolean;
  is_sold_a_la_carte: boolean;
  cart_compatibility: {
    a_la_carte: { allowed: boolean; classification: string; message?: string };
    unlimited: { allowed: boolean; classification: string; message?: string };
  };
  available_stock?: number | null;
};

type CheckoutPreview = {
  session_id: string;
  table_number: number;
  guest_count: number;
  a_la_carte_lines: Array<{ name: string; quantity: number; unit_price: number; total_price: number }>;
  unlimited_order_lines: Array<{ name: string; quantity: number; unit_price: number; total_price: number }>;
  unlimited_lines: Array<{ name: string; quantity: number; unit_price: number; total_price: number }>;
  leftover_lines: Array<{ name: string; quantity: number; total: number }>;
  subtotal: number;
  unlimited_amount: number;
  leftover_amount: number;
  discount_base_snapshot: number;
  discount_rate_snapshot: number;
  discounted_guest_count: number;
  discount_amount: number;
  total: number;
};

type CheckoutTransaction = {
  transaction_number: string;
  subtotal: number;
  tax: number;
  unlimited_amount: number;
  leftover_amount: number;
  discount_amount: number;
  discount_base_snapshot: number | null;
  discount_rate_snapshot: number | null;
  guest_count: number;
  discount_guest_count: number;
  total: number;
  payment_method: string;
  cash_received: number | null;
  change_due: number | null;
  created_at: string;
  table_number_snapshot: number | null;
  items: Array<{ quantity: number; unit_price: number; total_price: number; name_snapshot: string | null; selling_product: { name: string } }>;
  charges: Array<{ name_snapshot: string; quantity: number; unit_price: number; total_price: number }>;
  dining_session: { table: { table_number: number } };
};

type Props = {
  mode?: "service" | "kitchen" | "board" | "reservation-picker";
  boardPurpose?: "walk_in" | "existing_table" | "reservation";
  selectedReservationId?: string | null;
  reservationPartySize?: number;
  embedded?: boolean;
  initialSessionId?: string;
  onSessionSelected?: (sessionId: string) => void;
  onTableSelected?: (selection: {
    tableId: string;
    tableNumber: number;
    tableNumbers: number[];
    sessionId: string | null;
    hasUnlimitedSession: boolean;
    billPrintedAt: string | null;
    billPrintedGuestCount: number | null;
    billPrintedSeniorPwdCount: number | null;
  }) => void;
  onReservationTableSelectionChange?: (selection: Array<{ tableId: string; tableNumber: number; capacity: number }>) => void;
  onReservationSelected?: (reservation: UpcomingReservation) => void;
  onDraftStateChange?: (hasDrafts: boolean) => void;
  onBackToBoard?: () => void;
  boardActionLabel?: string;
  boardActionDisabled?: boolean;
  onBoardAction?: () => void;
};
type DraftItem = { productId: string; quantity: number };
type CommitOrderInput = { review: ReviewedOrder };
type DiningAction = { method: "post" | "patch"; url: string; body?: unknown };
export const LAST_COMMITTED_ORDER_STORAGE_KEY = "katana_last_committed_dining_order_id";
type DiningActionResult = {
  transaction?: CheckoutTransaction;
  replayed?: boolean;
  session?: { id: string };
};

function money(value: number) {
  return `PHP ${Number(value).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatTime(value: string) {
  return formatDateTime(value);
}

function normalizeTableStatus(status: string) {
  return status.trim().toLowerCase();
}

type TableBoardStatus = "available" | "occupied" | "reserved" | "unavailable";

function getTableBoardStatus(table: DiningTable, reservation?: UpcomingReservation): TableBoardStatus {
  const status = normalizeTableStatus(table.status);
  if (table.active_session || status === "occupied") return "occupied";
  if (table.linked_to_table_id || status === "unavailable") return "unavailable";
  if (reservation && ["upcoming", "late"].includes(reservation.state)) return "reserved";
  return status === "available" ? "available" : "unavailable";
}

function getTableOrderTypeLabel(session: DiningTable["active_session"]) {
  if (!session) return null;
  const hasUnlimited = Boolean(session.unlimited_sessions?.some((item) => ["active", "completed"].includes(item.status)))
    || Boolean(session.orders?.some((order) => order.order_type === "unlimited"));
  const hasAlaCarte = Boolean(session.orders?.some((order) =>
    order.order_type === "ala_carte"
    || (order.order_type === "unlimited"
      && order.items.some((item) => Number(item.unit_price) > 0)
      && order.items.some((item) => Number(item.unit_price) === 0))
  ));
  if (hasUnlimited && hasAlaCarte) return "Mix";
  return hasUnlimited ? "Unli" : "Ala Carte";
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#39;"
  })[character] ?? character);
}

export function printDiningOrderSlip(
  order: CommittedDiningOrder,
  isReprint = false,
  options: {
    cashierName?: string;
    tableTotal?: number | null;
    tableNumbers?: number[];
    orderType?: string;
    customerName?: string | null;
    pickupTime?: string | null;
    paymentNote?: string | null;
    roundNumber?: number | null;
    guestsAdded?: number | null;
    onError?: (error: unknown) => void;
    onUnassignedStation?: (itemCount: number) => void;
    onAfterPrint?: (slipCount: number) => void;
  } = {}
) {
  const profile = getPrintProfile();
  const storedMetadata = getOrderSlipPrintMetadata(order.id);
  const slips = renderOrderSlipPages(order, {
    cashierName: options.cashierName,
    tableTotal: options.tableTotal,
    tableNumbers: options.tableNumbers,
    orderType: options.orderType,
    customerName: options.customerName,
    pickupTime: options.pickupTime,
    paymentNote: options.paymentNote,
    roundNumber: options.roundNumber ?? storedMetadata.roundNumber,
    guestsAdded: options.guestsAdded ?? storedMetadata.guestsAdded,
    isReprint,
    profile
  });
  if (slips.unassignedItemCount > 0) {
    options.onUnassignedStation?.(slips.unassignedItemCount);
  }
  return printReceiptDocument({
    key: `order:${order.id}`,
    title: `Order ${order.order_number}`,
    content: "",
    pages: slips.pages,
    onError: options.onError,
    onAfterPrint: () => options.onAfterPrint?.(slips.pages.length)
  });
}

function errorMessage(error: unknown) {
  if (typeof error === "object" && error && "response" in error) {
    const response = (error as { response?: { data?: { message?: string } } }).response;
    return response?.data?.message ?? "The request could not be completed.";
  }
  return "The request could not be completed.";
}

function errorCode(error: unknown) {
  if (typeof error === "object" && error && "response" in error) {
    const response = (error as { response?: { data?: { code?: string } } }).response;
    return response?.data?.code;
  }
  return undefined;
}

export default function DiningService({
  mode = "service",
  boardPurpose = "walk_in",
  embedded = false,
  initialSessionId = "",
  onSessionSelected,
  onTableSelected,
  onReservationTableSelectionChange,
  selectedReservationId = null,
  reservationPartySize = 0,
  onReservationSelected,
  onDraftStateChange,
  onBackToBoard,
  boardActionLabel,
  boardActionDisabled = false,
  onBoardAction
}: Props) {
  const role = (localStorage.getItem("katana_role") ?? "").toLowerCase();
  const isAdmin = role === "admin";
  const kitchenOnly = mode === "kitchen";
  const boardOnly = mode === "board";
  const reservationOnly = mode === "reservation-picker";
  const MainContainer = embedded ? "div" : "main";
  const [selectedSessionId, setSelectedSessionId] = useState(initialSessionId);
  const [orderType, setOrderTypeState] = useState<"ala_carte" | "unlimited">(
    () => usePosCart.getState().dineOrderType
  );
  const [productId, setProductId] = useState("");
  const [quantity, setQuantity] = useState(1);
  const carts = usePosCart((state) => state.carts);
  const selectedDineOrderType = usePosCart((state) => state.dineOrderType);
  const draftKeys = usePosCart((state) => state.draftKeys);
  const setItemsFor = usePosCart((state) => state.setItemsFor);
  const addItemTo = usePosCart((state) => state.addItemTo);
  const clearCartFor = usePosCart((state) => state.clearCartFor);
  const rotateDraftKey = usePosCart((state) => state.rotateDraftKey);
  const setDineOrderType = usePosCart((state) => state.setDineOrderType);
  const selectCart = usePosCart((state) => state.selectCart);
  const [orderReview, setOrderReview] = useState<ReviewedOrder | null>(null);
  const [lastCommittedOrderId, setLastCommittedOrderId] = useState(
    () => sessionStorage.getItem(LAST_COMMITTED_ORDER_STORAGE_KEY) ?? ""
  );
  const [printError, setPrintError] = useState("");
  const confirmClickLocked = useRef(false);
  const packageCovers = usePosCart((state) => state.dineHeadcount);
  const setDineHeadcount = usePosCart((state) => state.setDineHeadcount);
  const [leftoverProductId, setLeftoverProductId] = useState("");
  const [leftoverQuantity, setLeftoverQuantity] = useState(0);
  const [cashReceived, setCashReceived] = useState("");
  const [checkoutGuestCount, setCheckoutGuestCount] = useState("");
  const [checkoutSeniorPwdCount, setCheckoutSeniorPwdCount] = useState("0");
  const [showCheckout, setShowCheckout] = useState(false);
  const [addTableOpen, setAddTableOpen] = useState(false);
  const [tableAvailabilitySelection, setTableAvailabilitySelection] = useState<TableAvailabilitySelection | null>(null);
  const [newTableCapacity, setNewTableCapacity] = useState("2");
  const [draggingTableId, setDraggingTableId] = useState<string | null>(null);
  const [dropTargetTableId, setDropTargetTableId] = useState<string | null>(null);
  const [temporaryTableReservationId, setTemporaryTableReservationId] = useState<string | null>(null);
  const [reservationTableSelection, setReservationTableSelection] = useState<string[]>([]);
  const [completedTransaction, setCompletedTransaction] = useState<CheckoutTransaction | null>(null);
  const boardDialogRef = useRef<HTMLDivElement>(null);
  const boardReturnFocusRef = useRef<HTMLElement | null>(null);
  const onBackToBoardRef = useRef(onBackToBoard);
  onBackToBoardRef.current = onBackToBoard;
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const diningPollingPaused = showCheckout || addTableOpen || Boolean(tableAvailabilitySelection);
  const aLaCarteDraftItems = carts.dine_in_ala_carte;
  const unlimitedDraftItems = carts.dine_in_unlimited;
  const cartKey: PosCartKey = orderType === "ala_carte" ? "dine_in_ala_carte" : "dine_in_unlimited";
  const draftItems = carts[cartKey].map(({ product, quantity: itemQuantity }) => ({
    productId: product.id,
    quantity: itemQuantity
  }));
  const draftKey = draftKeys[cartKey];
  const hasDraftItems = aLaCarteDraftItems.length > 0 || unlimitedDraftItems.length > 0;

  useEffect(() => {
    if (!boardOnly) return;

    boardReturnFocusRef.current = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    boardDialogRef.current?.focus();
    const handleBoardKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onBackToBoardRef.current?.();
        return;
      }
      if (event.key !== "Tab" || !boardDialogRef.current) return;
      const focusable = [...boardDialogRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), a[href], input:not([disabled]), [tabindex]:not([tabindex="-1"])'
      )];
      if (focusable.length === 0) {
        event.preventDefault();
        boardDialogRef.current.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", handleBoardKeyDown);
    return () => {
      document.removeEventListener("keydown", handleBoardKeyDown);
      const returnTarget = boardReturnFocusRef.current;
      window.requestAnimationFrame(() => {
        if (returnTarget?.isConnected) {
          returnTarget.focus();
          return;
        }
        const reservationList = document.querySelector<HTMLElement>('[aria-label="Today\'s reservation list"]');
        if (reservationList && boardPurpose === "reservation" && reservationForBoard) {
          const reservationButton = [...reservationList.querySelectorAll<HTMLButtonElement>("button")]
            .find((button) => button.textContent?.includes(reservationForBoard.customer_name));
          if (reservationButton) {
            reservationButton.focus();
            return;
          }
        }
        const orderAction = [...document.querySelectorAll<HTMLButtonElement>('[aria-label="POS order builder"] button')]
          .find((button) => /^(Proceed|Confirm & Print|Print order)$/.test(button.textContent?.trim() ?? ""));
        orderAction?.focus();
      });
    };
  }, [boardOnly]);

  useEffect(() => {
    onDraftStateChange?.(hasDraftItems);
  }, [hasDraftItems, onDraftStateChange]);
  useEffect(() => {
    setOrderTypeState(selectedDineOrderType);
  }, [selectedDineOrderType]);
  useEffect(() => {
    selectCart(cartKey);
  }, [cartKey, selectCart]);

  const tablesQuery = useQuery({
    queryKey: ["pos", "dining", "tables"],
    queryFn: async () => (await api.get<{ tables: DiningTable[] }>("/api/pos/dining/tables")).data.tables,
    enabled: !kitchenOnly,
    refetchInterval: diningPollingPaused ? false : 12000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: false
  });
  function getTableNumbers(tableNumber: number | null | undefined) {
    if (tableNumber == null) return undefined;
    const group = tablesQuery.data?.find((table) => table.table_number === tableNumber)?.combined_table_numbers;
    return group?.length ? group : [tableNumber];
  }
  const sessionsQuery = useQuery({
    queryKey: ["pos", "dining", "sessions"],
    queryFn: async () => (await api.get<{ sessions: DiningSession[] }>("/api/pos/dining/sessions")).data.sessions,
    enabled: !kitchenOnly,
    refetchInterval: diningPollingPaused ? false : 12000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: false
  });
  const upcomingReservationsQuery = useQuery({
    queryKey: ["pos", "dining", "upcoming-reservations"],
    queryFn: async () => (await api.get<{ reservations: UpcomingReservation[] }>(
      "/api/pos/dining/upcoming-reservations"
    )).data.reservations,
    enabled: !kitchenOnly,
    refetchInterval: diningPollingPaused ? false : 12000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: false
  });
  const kitchenQuery = useQuery({
    queryKey: ["pos", "kitchen", "orders"],
    queryFn: async () => (await api.get<{ orders: KitchenOrder[] }>("/api/pos/kitchen/orders")).data.orders,
    refetchInterval: 10000,
    enabled: !boardOnly
  });
  const productsQuery = usePosProductsQuery(!kitchenOnly && !boardOnly);
  const unlimitedSettingsQuery = useQuery({
    queryKey: ["admin", "unlimited", "settings"],
    queryFn: async () =>
      (await api.get<{ settings: UnlimitedSettings }>("/api/admin/unlimited/settings")).data.settings,
    enabled: !kitchenOnly && !boardOnly
  });
  const lastCommittedOrderQuery = useQuery({
    queryKey: ["pos", "dining", "committed-order", lastCommittedOrderId],
    queryFn: async () =>
      (await api.get<{ order: CommittedDiningOrder }>(
        `/api/pos/dining/orders/${encodeURIComponent(lastCommittedOrderId)}`
      )).data.order,
    enabled: !kitchenOnly && !boardOnly && Boolean(lastCommittedOrderId),
    retry: false
  });
  const lastCommittedOrder = lastCommittedOrderQuery.data ?? null;
  const session = sessionsQuery.data?.find((item) => item.id === selectedSessionId) ?? null;
  const activeUnlimited = session?.unlimited_sessions.find((item) => item.status === "active") ?? null;
  const checkoutGuestCountValue = Number(checkoutGuestCount);
  const checkoutSeniorPwdCountValue = Number(checkoutSeniorPwdCount);
  const checkoutHeadcountValid = checkoutGuestCount.trim() !== ""
    && checkoutSeniorPwdCount.trim() !== ""
    && Number.isInteger(checkoutGuestCountValue)
    && checkoutGuestCountValue >= 1
    && Number.isInteger(checkoutSeniorPwdCountValue)
    && checkoutSeniorPwdCountValue >= 0
    && checkoutSeniorPwdCountValue <= checkoutGuestCountValue;
  const orderedReservations = [...(upcomingReservationsQuery.data ?? [])].sort((left, right) => {
    const priority = (state: UpcomingReservation["state"]) =>
      state === "arrived" || state === "late" ? 0 : 1;
    return priority(left.state) - priority(right.state) || left.time.localeCompare(right.time);
  });
  const reservationForBoard = orderedReservations.find((item) => item.id === selectedReservationId) ?? null;
  const boardRequiredPartySize = reservationPartySize || reservationForBoard?.party_size || 0;
  const reservationsByTableNumber = new Map<number, UpcomingReservation>();
  for (const reservation of orderedReservations) {
    for (const tableNumber of [...reservation.table_numbers, ...reservation.temporary_table_numbers]) {
      reservationsByTableNumber.set(tableNumber, reservation);
    }
  }
  const tableBoardSections: Array<{ status: TableBoardStatus; title: string; tables: DiningTable[] }> = [
    { status: "available", title: "Available", tables: [] },
    { status: "occupied", title: "Occupied", tables: [] },
    { status: "reserved", title: "Reserved", tables: [] },
    { status: "unavailable", title: "Unavailable", tables: [] }
  ];
  for (const table of tablesQuery.data ?? []) {
    if (table.linked_to_table_id) continue;
    const status = getTableBoardStatus(table, reservationsByTableNumber.get(table.table_number));
    tableBoardSections.find((section) => section.status === status)?.tables.push(table);
  }
  const activeUnlimitedRootIds = new Set((sessionsQuery.data ?? [])
    .filter((item) => item.unlimited_sessions.some((unlimited) =>
      unlimited.status === "active" &&
      Boolean(unlimited.first_round_at) &&
      new Date(unlimited.ends_at).getTime() > Date.now()
    ))
    .map((item) => item.table_id));
  const activeUnlimitedTableIds = new Set((tablesQuery.data ?? [])
    .filter((table) => activeUnlimitedRootIds.has(table.linked_to_table_id ?? table.id))
    .map((table) => table.id));
  const compatibilityForCart = (product: PosProduct, cartType: "ala_carte" | "unlimited") =>
    cartType === "ala_carte"
      ? product.cart_compatibility.a_la_carte
      : product.cart_compatibility.unlimited;
  const availableProducts = useMemo(
    () => (productsQuery.data ?? []).filter((item) => item.is_available && compatibilityForCart(item, orderType).allowed),
    [orderType, productsQuery.data]
  );
  const productsById = useMemo(
    () => new Map((productsQuery.data ?? []).map((item) => [item.id, item])),
    [productsQuery.data]
  );
  const writeDraftItems = (targetCart: PosCartKey, nextItems: DraftItem[]) => {
    const currentItems = usePosCart.getState().carts[targetCart];
    const resolvedItems = nextItems.map((item) => {
      const product = productsById.get(item.productId)
        ?? currentItems.find((cartItem) => cartItem.product.id === item.productId)?.product;
      if (!product) return null;
      return { product, quantity: item.quantity };
    });
    if (resolvedItems.some((item) => item === null)) {
      toast("A cart product is no longer available. Reload products before editing this order.");
      return false;
    }
    setItemsFor(targetCart, resolvedItems.filter((item): item is NonNullable<typeof item> => item !== null));
    return true;
  };
  const changeOrderType = (nextOrderType: "ala_carte" | "unlimited") => {
    setOrderTypeState(nextOrderType);
    setDineOrderType(nextOrderType);
    selectCart(nextOrderType === "ala_carte" ? "dine_in_ala_carte" : "dine_in_unlimited");
    setProductId("");
    setOrderReview(null);
  };

  const refreshQueries = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["pos", "dining", "tables"], exact: true }),
      queryClient.invalidateQueries({ queryKey: ["pos", "dining", "sessions"], exact: true }),
      queryClient.invalidateQueries({ queryKey: ["pos", "dining", "upcoming-reservations"], exact: true }),
      queryClient.invalidateQueries({ queryKey: ["pos", "kitchen", "orders"], exact: true }),
      queryClient.invalidateQueries({ queryKey: ["inventory"] })
    ]);
  };
  const runMutation = useMutation({
    mutationFn: async (action: DiningAction): Promise<DiningActionResult> => {
      if (action.method === "post") {
        const request = async () => (await api.post<{
          transaction?: CheckoutTransaction;
          replayed?: boolean;
          session?: { id: string };
        }>(action.url, action.body)).data;
        const checkoutMatch = action.url.match(/^\/api\/pos\/dining\/sessions\/([^/]+)\/checkout$/);
        if (checkoutMatch) {
          const sessionId = checkoutMatch[1];
          return runIdempotentRequest(
            request,
            async () => (await api.get<{
              transaction?: CheckoutTransaction;
              replayed?: boolean;
              session?: { id: string };
            }>(`/api/pos/dining/sessions/${encodeURIComponent(sessionId)}/checkout-result`)).data,
            "table checkout"
          );
        }
        return request();
      }
      await api.patch(action.url, action.body);
      return {};
    },
    onSuccess: async (result, action) => {
      await refreshQueries();
      if (action.url === "/api/pos/dining/tables") {
        setAddTableOpen(false);
        setNewTableCapacity("2");
      }
      if (action.url.endsWith("/combine")) {
        setDraggingTableId(null);
        setDropTargetTableId(null);
        toast("Tables combined.");
      }
      if (action.url.endsWith("/availability")) {
        setTableAvailabilitySelection(null);
        toast("Table availability updated.");
      }
      if (action.url.endsWith("/uncombine")) {
        setTableAvailabilitySelection(null);
        toast("Tables uncombined.");
      }
      if (action.url.endsWith("/checkout")) {
        if (result.transaction) setCompletedTransaction(result.transaction);
        const tableNumber = session?.table.table_number ?? result.transaction?.table_number_snapshot;
        queryClient.invalidateQueries({ queryKey: ["products"] });
        toast(`Payment complete, Table ${tableNumber ?? ""} is free`);
        setSelectedSessionId("");
        resetDraftForSessionChange();
        setShowCheckout(false);
        setCashReceived("");
      }
      if (result.session && (
        action.url === "/api/pos/dining/sessions" ||
        action.url.endsWith("/seat") ||
        action.url.endsWith("/temporary-table")
      )) {
        setSelectedSessionId(result.session.id);
        onSessionSelected?.(result.session.id);
        resetDraftForSessionChange();
        setTemporaryTableReservationId(null);
        setShowCheckout(false);
      }
    },
    onError: (error, action) => {
      if (action.url.endsWith("/seat") && errorCode(error) === "RESERVATION_TABLE_UNAVAILABLE") {
        setTemporaryTableReservationId(action.url.split("/")[5] ?? null);
        toast("An assigned table is busy or unavailable. Add a temporary table for this reservation.", "error");
        return;
      }
      toast(errorMessage(error), "error");
    }
  });
  const checkoutPreviewQuery = useQuery({
    queryKey: ["pos", "dining", "checkout-preview", selectedSessionId, checkoutGuestCount, checkoutSeniorPwdCount],
    queryFn: async () => {
      const query = new URLSearchParams({
        guestCount: checkoutGuestCount,
        seniorPwdCount: checkoutSeniorPwdCount
      });
      return (await api.get<CheckoutPreview>(
        `/api/pos/dining/sessions/${selectedSessionId}/checkout-preview?${query.toString()}`
      )).data;
    },
    enabled: !kitchenOnly && !boardOnly && Boolean(selectedSessionId) && showCheckout && checkoutHeadcountValid,
    refetchInterval: 10000,
    retry: false
  });

  const commitOrder = useMutation({
    mutationFn: async ({ review }: CommitOrderInput) => {
      const body = {
          idempotencyKey: review.idempotencyKey,
          orderType: review.orderType,
          ...(review.unlimitedSessionId ? { unlimitedSessionId: review.unlimitedSessionId } : {}),
          items: review.items.map(({ productId, quantity, expectedUnitPrice }) => ({
            productId,
            quantity,
            expectedUnitPrice
          }))
      };
      return runIdempotentRequest(
        async () => (await api.post<{ order: CommittedDiningOrder; replayed: boolean }>(
          `/api/pos/dining/sessions/${review.sessionId}/orders`,
          body
        )).data,
        async () => (await api.get<{ order: CommittedDiningOrder; replayed: boolean }>(
          `/api/pos/dining/orders/by-idempotency-key/${encodeURIComponent(review.idempotencyKey)}`
        )).data,
        "dine-in order confirmation"
      );
    },
    onSuccess: async (result, input) => {
      const cartType = input.review.orderType;
      sessionStorage.setItem(LAST_COMMITTED_ORDER_STORAGE_KEY, result.order.id);
      setLastCommittedOrderId(result.order.id);
      const currentRound = cartType === "unlimited" ? activeUnlimited?.rounds?.slice(-1)[0] : undefined;
      saveOrderSlipPrintMetadata(result.order.id, {
        roundNumber: currentRound?.round_number,
        guestsAdded: currentRound?.round_number && currentRound.round_number > 1
          ? currentRound.pax_count
          : undefined
      });
      if (cartType === "ala_carte") {
        clearCartFor("dine_in_ala_carte");
      } else {
        clearCartFor("dine_in_unlimited");
      }
      rotateDraftKey(cartType === "ala_carte" ? "dine_in_ala_carte" : "dine_in_unlimited");
      setOrderReview(null);
      setPrintError("");
      confirmClickLocked.current = false;
      const printed = printDiningOrderSlip(result.order, false, {
        cashierName: currentCashierName(),
        orderType: input.review.orderType,
        tableNumbers: getTableNumbers(result.order.table_number_snapshot),
        onError: (error) => {
          console.error("Dine-in order printing failed", error);
          setPrintError("The order was saved, but printing failed. Use Reprint to try again.");
          toast("The order was saved, but printing failed. Use Reprint to try again.", "error");
        },
        onUnassignedStation: (itemCount) => toast(
          `${itemCount} item${itemCount === 1 ? "" : "s"} ${itemCount === 1 ? "has" : "have"} no kitchen station. Set the station in Menu products.`,
          "warning"
        ),
        onAfterPrint: (slipCount) => toast(
          slipCount === 1 ? "Order slip printed" : `${slipCount} order slips printed`
        )
      });
      if (!printed) {
        setPrintError("This order is already being printed. Use Reprint after it finishes.");
        toast("This order is already being printed. Use Reprint after it finishes.", "error");
      }
      await refreshQueries();
      await queryClient.invalidateQueries({ queryKey: ["products"] });
    },
    onError: async (error) => {
      confirmClickLocked.current = false;
      if (errorCode(error) === "PRODUCT_PRICE_CHANGED") {
        setOrderReview(null);
        await queryClient.invalidateQueries({ queryKey: ["products"], exact: true });
      }
      toast(errorMessage(error), "error");
    }
  });
  const currentOrderMutation = useMutation({
    mutationFn: async (input: { orderId: string; status: "prepared" | "ready" | "released" | "cancelled" }) =>
      (await api.patch(`/api/pos/kitchen/orders/${input.orderId}/status`, { status: input.status })).data,
    onSuccess: async (_data, input) => {
      await refreshQueries();
      if (input.status === "released") {
        await queryClient.invalidateQueries({ queryKey: ["products"] });
        toast("Ticket released; ingredient stock was deducted.");
      }
      if (input.status === "cancelled") toast("Reserved ingredients were released.");
    },
    onError: (error) => toast(errorMessage(error), "error")
  });

  const currentOrders = kitchenQuery.data ?? [];
  const orderControlsDisabled = commitOrder.isPending || runMutation.isPending;

  function runAction(method: "post" | "patch", url: string, body?: unknown) {
    const startsSession = method === "post" && (
      url === "/api/pos/dining/sessions" ||
      url.endsWith("/seat") ||
      url.endsWith("/temporary-table")
    );
    if (startsSession) {
      if (commitOrder.isPending) {
        toast("Wait for the current order to finish before seating another table.");
        return;
      }
      if (hasDraftItems && !window.confirm("Starting another table session will keep both unconfirmed carts. Continue?")) {
        return;
      }
    }
    runMutation.mutate({ method, url, body });
  }

  function canDragTable(table: DiningTable) {
    return getTableBoardStatus(table, reservationsByTableNumber.get(table.table_number)) === "available"
      && !table.linked_to_table_id
      && (table.combined_table_numbers?.length ?? 1) === 1;
  }

  function canAcceptTableDrop(table: DiningTable) {
    const status = getTableBoardStatus(table, reservationsByTableNumber.get(table.table_number));
    return !table.linked_to_table_id && (status === "available" || status === "occupied");
  }

  function handleTableDragStart(event: DragEvent<HTMLElement>, table: DiningTable) {
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", table.id);
    setDraggingTableId(table.id);
  }

  function handleTableDragOver(event: DragEvent<HTMLElement>, table: DiningTable) {
    if (!draggingTableId || draggingTableId === table.id || !canAcceptTableDrop(table)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    setDropTargetTableId(table.id);
  }

  function handleTableDrop(event: DragEvent<HTMLElement>, table: DiningTable) {
    event.preventDefault();
    const sourceTableId = event.dataTransfer.getData("text/plain") || draggingTableId;
    if (!sourceTableId || sourceTableId === table.id || !canAcceptTableDrop(table)) return;
    runAction("post", `/api/pos/dining/tables/${encodeURIComponent(sourceTableId)}/combine`, {
      targetTableId: table.id
    });
  }

  function resetDraftForSessionChange() {
    setOrderReview(null);
    setProductId("");
    setQuantity(1);
    setCheckoutGuestCount("");
    setCheckoutSeniorPwdCount("0");
  }

  function canConvertDraftToUnlimited(items: DraftItem[]) {
    let hasIncludedProduct = false;
    for (const item of items) {
      const classification = productsById.get(item.productId)?.cart_compatibility.a_la_carte.classification;
      if (classification === "included_in_unlimited") {
        hasIncludedProduct = true;
      } else if (classification !== "beverage_add_on") {
        return false;
      }
    }
    return items.length > 0 && hasIncludedProduct;
  }

  function cartUnitPrice(product: PosProduct, cartType: "ala_carte" | "unlimited") {
    const classification = compatibilityForCart(product, cartType).classification;
    return cartType === "unlimited" && (
      classification === "included_in_unlimited" || classification === "unlimited_only"
    )
      ? 0
      : Number(product.price);
  }

  function addDraftItem() {
    if (!productId || !Number.isInteger(quantity) || quantity < 1) {
      toast("Choose a product and a whole-number quantity.");
      return;
    }
    const selectedProduct = productsById.get(productId);
    const compatibility = selectedProduct ? compatibilityForCart(selectedProduct, orderType) : undefined;
    if (!selectedProduct || !compatibility?.allowed) {
      toast(compatibility?.message ?? "This product is not available in the selected cart.");
      return;
    }
    const nextItems = [...draftItems, { productId, quantity }];
    const shouldOfferConversion = orderType === "ala_carte"
      && !canConvertDraftToUnlimited(draftItems)
      && canConvertDraftToUnlimited(nextItems);
    if (!writeDraftItems(cartKey, nextItems)) return;
    setOrderReview(null);
    setShowCheckout(false);
    setProductId("");
    setQuantity(1);
    if (shouldOfferConversion && window.confirm(
      "These items are included in Unlimited or are beverage add-ons. Convert this cart to the Unlimited cart? Included items are free; beverage add-ons are charged at menu price. Start an Unlimited package before confirming."
    )) {
      if (!writeDraftItems("dine_in_ala_carte", [])) return;
      if (!writeDraftItems("dine_in_unlimited", [...carts.dine_in_unlimited.map(({ product, quantity: itemQuantity }) => ({
        productId: product.id,
        quantity: itemQuantity
      })), ...nextItems])) return;
      rotateDraftKey("dine_in_ala_carte");
      changeOrderType("unlimited");
      setOrderReview(null);
    }
  }

  function reviewDraftOrder() {
    if (!session || draftItems.length === 0) {
      toast("Add at least one item before reviewing the order.");
      return;
    }
    if (orderType === "unlimited" && !activeUnlimited) {
      toast("Start an Unlimited package for this table before reviewing its order.");
      return;
    }
    const items: ReviewedOrder["items"] = [];
    for (const item of draftItems) {
      const product = productsById.get(item.productId);
      const compatibility = product ? compatibilityForCart(product, orderType) : undefined;
      const price = product ? cartUnitPrice(product, orderType) : Number.NaN;
      if (!product || !product.is_available || !compatibility?.allowed || !Number.isFinite(price) || price < 0) {
        toast("A selected product is no longer available or has an invalid price. Review the cart again.");
        return;
      }
      items.push({
        productId: item.productId,
        name: product.name,
        quantity: item.quantity,
        expectedUnitPrice: Number(price.toFixed(2))
      });
    }
    setOrderReview({
      sessionId: session.id,
      tableNumber: session.table.table_number,
      orderType,
      ...(orderType === "unlimited" && activeUnlimited ? { unlimitedSessionId: activeUnlimited.id } : {}),
      idempotencyKey: draftKey,
      items
    });
  }

  function confirmAndPrint() {
    if (!orderReview || confirmClickLocked.current || commitOrder.isPending) return;
    confirmClickLocked.current = true;
    setPrintError("");
    commitOrder.mutate({ review: orderReview });
  }

  function reprintLastOrder() {
    if (!lastCommittedOrder) return;
    const printed = printDiningOrderSlip(lastCommittedOrder, true, {
      cashierName: currentCashierName(),
      tableNumbers: getTableNumbers(lastCommittedOrder.table_number_snapshot),
      onUnassignedStation: (itemCount) => toast(
        `${itemCount} item${itemCount === 1 ? "" : "s"} ${itemCount === 1 ? "has" : "have"} no kitchen station. Set the station in Menu products.`,
        "warning"
      ),
      onError: (error) => {
        console.error("Dine-in order reprinting failed", error);
        setPrintError("The order is still saved, but reprinting failed. Try Reprint again.");
        toast("The order is still saved, but reprinting failed. Try Reprint again.");
      }
    });
    if (printed) setPrintError("");
    else setPrintError("This order is already being printed. Try again when printing finishes.");
  }

  function printTicket(order: KitchenOrder) {
    const items = order.items.map((item) =>
      `<div class="item-row"><strong class="item-quantity">${item.quantity}x</strong><span class="item-name">${escapeHtml(item.name_snapshot)}</span></div>`
    ).join("");
    const content = `
      <header class="receipt-header"><h1 class="receipt-title order-title">TABLE ${order.dining_session.table.table_number}</h1></header>
      <h2 class="kitchen-station-title">${order.order_type === "unlimited" ? "UNLIMITED" : "A LA CARTE"}</h2>
      <p class="slip-pair">${escapeHtml(shortRef(order.order_number))}</p>
      <p class="reprint-label">${escapeHtml(formatTime(order.created_at))}</p>
      <div class="heavy-divider"></div>
      <section class="receipt-section">${items}</section>
      <div class="receipt-feed" aria-hidden="true"></div>`;
    printReceiptDocument({
      key: `ticket:${order.id}`,
      title: `Kitchen ticket ${order.order_number}`,
      content,
      onError: (error) => {
        console.error("Kitchen ticket printing failed", error);
        toast("The kitchen ticket could not be prepared for printing.", "error");
      }
    });
  }

  if (kitchenOnly) {
    return (
      <main className="min-h-screen bg-slate-100 px-4 py-5 lg:pr-6">
        <div className="mx-auto max-w-7xl space-y-5">
          <header>
            <p className="text-sm font-bold uppercase text-red-700">Kitchen</p>
            <h1 className="text-3xl font-black text-slate-950">Kitchen tickets</h1>
          </header>
          {kitchenQuery.isError && <p className="rounded bg-red-50 p-3 text-sm text-red-800">Unable to load kitchen tickets.</p>}
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {currentOrders.map((order) => (
              <article key={order.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold uppercase text-red-700">{order.order_type === "unlimited" ? "Unlimited" : "A la carte"}</p>
                    <h2 className="text-xl font-black">Table {order.dining_session.table.table_number}</h2>
                    <p className="text-xs text-slate-500" title={order.order_number}>{shortRef(order.order_number)} · {formatTime(order.created_at)}</p>
                  </div>
                  <button className="rounded border p-2 text-slate-700 hover:bg-slate-50" onClick={() => printTicket(order)} aria-label="Print kitchen ticket">
                    <Printer className="h-4 w-4" />
                  </button>
                </div>
                <ul className="my-4 divide-y divide-slate-100">
                  {order.items.map((item) => (
                    <li key={item.id} className="py-2 text-sm font-semibold">
                      {item.quantity} × {item.name_snapshot}
                    </li>
                  ))}
                </ul>
                <p className="mb-3 text-sm font-bold uppercase text-slate-600">Status: {humanizeEnum(order.status)}</p>
                <div className="flex flex-wrap gap-2">
                  {order.status === "reserved" && (
                    <>
                      <ActionButton disabled={currentOrderMutation.isPending} onClick={() => currentOrderMutation.mutate({ orderId: order.id, status: "prepared" })}>Prepared</ActionButton>
                      <ActionButton tone="muted" disabled={currentOrderMutation.isPending} onClick={() => currentOrderMutation.mutate({ orderId: order.id, status: "cancelled" })}>Cancel ticket</ActionButton>
                    </>
                  )}
                  {order.status === "prepared" && <ActionButton disabled={currentOrderMutation.isPending} onClick={() => currentOrderMutation.mutate({ orderId: order.id, status: "ready" })}>Ready</ActionButton>}
                  {order.status === "ready" && <ActionButton disabled={currentOrderMutation.isPending} onClick={() => currentOrderMutation.mutate({ orderId: order.id, status: "released" })}>Release / serve</ActionButton>}
                </div>
              </article>
            ))}
            {!kitchenQuery.isLoading && currentOrders.length === 0 && <p className="rounded-xl border border-dashed p-8 text-center text-slate-500 md:col-span-2 xl:col-span-3">No open kitchen tickets.</p>}
          </div>
        </div>
      </main>
    );
  }

  return (
    <MainContainer
      className={boardOnly && embedded
        ? "pos-table-modal-backdrop"
        : embedded ? "space-y-5" : "min-h-screen bg-slate-100 px-4 py-5 lg:pr-6"}
      onClick={boardOnly && embedded ? (event) => {
        if (event.target === event.currentTarget) onBackToBoard?.();
      } : undefined}
    >
      <div
        ref={boardOnly ? boardDialogRef : undefined}
        role={boardOnly ? "dialog" : undefined}
        aria-modal={boardOnly ? true : undefined}
        aria-labelledby={boardOnly ? "pos-table-board-title" : undefined}
        tabIndex={boardOnly ? -1 : undefined}
        className={`${embedded ? "space-y-5" : "mx-auto max-w-7xl space-y-5"}${boardOnly && embedded ? " pos-table-modal" : ""}`}
      >
        <header className={`flex flex-wrap items-end justify-between gap-3${boardOnly && embedded ? " pos-table-modal-header" : ""}`}>
          <div>
            <p className="text-sm font-bold uppercase text-red-700">{boardOnly && embedded ? "Point of Sale" : "Point of sale"}</p>
            <h1 id={boardOnly && embedded ? "pos-table-board-title" : undefined} className="text-3xl font-black text-slate-950">
              {boardOnly ? "Table board" : reservationOnly ? "Today's reservations" : embedded ? "Dine-in ordering" : "Table service"}
            </h1>
            {boardOnly && embedded && (
              <p className="pos-table-modal-subtitle">
                {boardPurpose === "reservation"
                  ? "Choose available table(s) for this reservation."
                  : boardPurpose === "existing_table"
                    ? "Select an occupied table to continue its active order."
                    : "Choose an available table for this walk-in."}
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {!boardOnly && <p className="text-sm text-slate-500">New dine-in orders deduct stock at Confirm &amp; Print; legacy kitchen tickets deduct when released.</p>}
            {(boardOnly || reservationOnly) && onBackToBoard && (
              <ActionButton tone="muted" className={boardOnly && embedded ? "pos-table-modal-back-button" : ""} onClick={onBackToBoard}>
                {boardOnly && boardPurpose === "reservation" ? "Back to reservations" : "Back to POS"}
              </ActionButton>
            )}
            {embedded && !boardOnly && !reservationOnly && onBackToBoard && (
              <ActionButton tone="muted" onClick={onBackToBoard}>Back to table board</ActionButton>
            )}
            {isAdmin && (boardOnly || (!embedded && !reservationOnly)) && (
              <ActionButton tone="muted" onClick={() => setAddTableOpen(true)}>Add table</ActionButton>
            )}
          </div>
        </header>
        {boardOnly && (
          <section aria-label="Table board" className="space-y-4">
            {boardPurpose === "reservation" && reservationForBoard && (
              <div className="rounded-lg border border-amber-300 bg-amber-50 p-4">
                <p className="font-bold text-amber-950">Assign table(s) for {reservationForBoard.customer_name}</p>
                <p className="mt-1 text-sm text-amber-900">
                  {boardRequiredPartySize} guests · {reservationForBoard.time}. Select available table(s) with enough seats; larger tables are okay.
                </p>
              </div>
            )}
            <div className="pos-table-status-legend flex flex-wrap gap-2 text-xs font-semibold" aria-label="Table status legend">
              <span className="rounded bg-emerald-100 px-2 py-1 text-emerald-900">Free</span>
              <span className="rounded bg-red-100 px-2 py-1 text-red-900">Occupied</span>
              <span className="rounded bg-amber-100 px-2 py-1 text-amber-900">Reserved</span>
              <span className="rounded bg-slate-200 px-2 py-1 text-slate-800">Unavailable</span>
            </div>
            {(tablesQuery.isError || upcomingReservationsQuery.isError) && (
              <p role="alert" className="rounded bg-red-50 p-3 text-sm text-red-800">Unable to load table availability.</p>
            )}
            {tablesQuery.isLoading ? (
              <p className="text-sm text-slate-600">Loading tables...</p>
            ) : (
              <div className="pos-table-status-layout">
                {tableBoardSections.map((section, sectionIndex) => (
                  <section
                    key={section.status}
                    aria-label={`${section.title} tables`}
                    className={`pos-table-status-section ${sectionIndex < 2 ? "is-primary" : ""}`}
                  >
                    <header className="pos-table-status-heading">
                      <h2>{section.title}</h2>
                      <span>{section.tables.length}</span>
                    </header>
                    <div className="pos-table-grid">
                      {section.tables.map((table) => {
                        const state = section.status;
                        const reservation = reservationsByTableNumber.get(table.table_number);
                        const heldForSelectedReservation = reservation?.id === selectedReservationId;
                        const isCombinedTable = (table.combined_table_numbers?.length ?? 1) > 1;
                        const canSelect = boardPurpose === "walk_in"
                          ? state === "available"
                          : boardPurpose === "reservation"
                            ? !isCombinedTable && (
                              state === "available" || (state === "reserved" && heldForSelectedReservation)
                            )
                            : state === "occupied" && Boolean(table.active_session);
                        const canConfigureAvailability = boardPurpose === "existing_table"
                          && (state === "available" || state === "unavailable");
                        const canOpenTile = canSelect || canConfigureAvailability;
                        const reservationTableSelected = reservationTableSelection.includes(table.id);
                        const stateClass = state === "available"
                          ? "border-emerald-300 bg-emerald-50 text-emerald-950"
                          : state === "occupied"
                            ? "border-red-300 bg-red-50 text-red-950"
                            : state === "reserved"
                              ? "border-amber-300 bg-amber-50 text-amber-950"
                              : "border-slate-300 bg-slate-100 text-slate-800";
                        const label = state[0].toUpperCase() + state.slice(1);
                        const groupNumbers = table.combined_table_numbers?.length
                          ? table.combined_table_numbers
                          : [table.table_number];
                        const title = groupNumbers.length > 1
                          ? `Tables ${groupNumbers.join(" + ")}`
                          : `Table ${table.table_number}`;
                        const contents = (
                          <>
                            {reservationTableSelected && <span className="pos-table-check"><Check aria-hidden="true" /></span>}
                            <span className="text-xl font-bold">{title}</span>
                            <span className="text-sm">
                              {table.combined_capacity ?? table.capacity} seats{groupNumbers.length > 1 ? " combined" : ""}
                            </span>
                            <span className="pos-table-status-label mt-2 text-sm font-semibold">{label}</span>
                            {table.active_session && (
                              <span className="mt-2 grid gap-1 text-xs">
                                <span>Order ID {table.active_session.display_order_id ?? "—"}</span>
                                <span>{reservation?.customer_name ? `Booked · ${reservation.customer_name}` : "Walk-in"} · {getTableOrderTypeLabel(table.active_session)}</span>
                              </span>
                            )}
                            {boardPurpose === "reservation" && heldForSelectedReservation && (
                              <span className="mt-2 text-xs font-semibold">Currently held for this booking</span>
                            )}
                            {boardPurpose === "reservation" && isCombinedTable && (
                              <span className="mt-2 text-xs font-semibold">Combined tables are available for walk-ins.</span>
                            )}
                          </>
                        );
                        const dragProps = {
                          draggable: canDragTable(table),
                          onDragStart: (event: DragEvent<HTMLElement>) => handleTableDragStart(event, table),
                          onDragEnd: () => {
                            setDraggingTableId(null);
                            setDropTargetTableId(null);
                          },
                          onDragOver: (event: DragEvent<HTMLElement>) => handleTableDragOver(event, table),
                          onDragLeave: () => setDropTargetTableId((current) => current === table.id ? null : current),
                          onDrop: (event: DragEvent<HTMLElement>) => handleTableDrop(event, table),
                          className: `pos-table-card ${isCombinedTable ? "is-combined" : ""} ${dropTargetTableId === table.id ? "is-drop-target" : ""}`
                        };
                        return canOpenTile ? (
                          <button
                            key={table.id}
                            {...dragProps}
                            type="button"
                            aria-label={`${boardPurpose === "reservation" ? "Choose" : canConfigureAvailability ? "Configure" : "Select"} ${title}, ${label}`}
                            aria-pressed={boardPurpose === "reservation" ? reservationTableSelected : undefined}
                            className={`${dragProps.className} is-selectable grid min-h-20 place-items-center rounded-lg border px-2 py-2 transition ${stateClass} ${reservationTableSelected ? "is-selected" : ""}`}
                            onClick={() => {
                              if (canConfigureAvailability) {
                                setTableAvailabilitySelection({ table, status: state });
                                return;
                              }
                              if (boardPurpose === "reservation") {
                                const nextSelection = reservationTableSelection.includes(table.id)
                                  ? reservationTableSelection.filter((id) => id !== table.id)
                                  : [...reservationTableSelection, table.id];
                                setReservationTableSelection(nextSelection);
                                onReservationTableSelectionChange?.(
                                  nextSelection
                                    .map((id) => tablesQuery.data?.find((candidate) => candidate.id === id))
                                    .filter((candidate): candidate is DiningTable => Boolean(candidate))
                                    .sort((left, right) => left.table_number - right.table_number)
                                    .map((candidate) => ({
                                      tableId: candidate.id,
                                      tableNumber: candidate.table_number,
                                      capacity: candidate.capacity
                                    }))
                                );
                                return;
                              }
                              onTableSelected?.({
                                tableId: table.id,
                                tableNumber: table.table_number,
                                tableNumbers: groupNumbers,
                                sessionId: table.active_session?.id ?? null,
                                hasUnlimitedSession: Boolean(table.active_session?.unlimited_sessions?.some(
                                  (unlimitedSession) => ["active", "completed"].includes(unlimitedSession.status)
                                )),
                                billPrintedAt: table.active_session?.bill_printed_at ?? null,
                                billPrintedGuestCount: table.active_session?.bill_printed_guest_count ?? null,
                                billPrintedSeniorPwdCount: table.active_session?.bill_printed_senior_pwd_count ?? null
                              });
                            }}
                          >
                            {contents}
                          </button>
                        ) : (
                          <article
                            key={table.id}
                            {...dragProps}
                            aria-label={`${groupNumbers.length > 1 ? `Tables ${groupNumbers.join(" + ")}` : `Table ${table.table_number}`}, ${label}`}
                            className={`${dragProps.className} grid min-h-20 place-items-center rounded-lg border px-2 py-2 ${stateClass}`}
                          >
                            {contents}
                          </article>
                        );
                      })}
                      {section.tables.length === 0 && (
                        <p className="rounded border border-dashed p-4 text-sm text-slate-500">No tables.</p>
                      )}
                    </div>
                  </section>
                ))}
              </div>
            )}
            {boardOnly && embedded && (
              <footer className="pos-table-modal-footer">
                <div className="min-w-0 flex-1">
                  {boardPurpose === "reservation" && (
                    <>
                      <p className="text-sm font-semibold text-slate-900">
                        {reservationTableSelection.reduce((sum, id) =>
                          sum + (tablesQuery.data?.find((table) => table.id === id)?.capacity ?? 0), 0
                        )} seats selected / {boardRequiredPartySize} guests
                      </p>
                      {reservationTableSelection.length > 0 && (
                        <p className="text-xs text-slate-600">
                          Selected table{reservationTableSelection.length === 1 ? "" : "s"}: {reservationTableSelection
                            .map((id) => tablesQuery.data?.find((table) => table.id === id)?.table_number)
                            .filter((tableNumber): tableNumber is number => tableNumber !== undefined)
                            .sort((left, right) => left - right)
                            .join(", ")}
                        </p>
                      )}
                      <div className="pos-reservation-capacity-track" aria-hidden="true">
                        <span style={{
                          width: `${boardRequiredPartySize > 0
                            ? Math.min(100, reservationTableSelection.reduce((sum, id) =>
                              sum + (tablesQuery.data?.find((table) => table.id === id)?.capacity ?? 0), 0
                            ) / boardRequiredPartySize * 100)
                            : 0}%`
                        }} />
                      </div>
                    </>
                  )}
                  {boardPurpose !== "reservation" && (
                    <p className="text-sm text-slate-600">
                      {boardPurpose === "existing_table"
                        ? "Select an occupied table or configure an available table."
                        : "Select a free table to continue."}
                    </p>
                  )}
                </div>
                {boardActionLabel && onBoardAction && (
                  <ActionButton className="pos-primary-action" disabled={boardActionDisabled} onClick={onBoardAction}>
                    {boardActionLabel}
                  </ActionButton>
                )}
              </footer>
            )}
          </section>
        )}
        {reservationOnly && (
          <section aria-label="Today's reservation list" className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            {upcomingReservationsQuery.isError && <p role="alert" className="text-sm text-red-700">Unable to load today's reservations.</p>}
            {upcomingReservationsQuery.isLoading ? (
              <p className="text-sm text-slate-500">Loading reservations...</p>
            ) : orderedReservations.length === 0 ? (
              <p className="text-sm text-slate-500">No reservations are available today.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {orderedReservations.map((reservation) => (
                  <li key={reservation.id} className="py-2 first:pt-0 last:pb-0">
                    <button
                      type="button"
                      className="flex w-full flex-wrap items-center justify-between gap-3 rounded-lg p-3 text-left hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
                      disabled={reservation.state === "arrived"}
                      onClick={() => onReservationSelected?.(reservation)}
                    >
                      <span>
                        <span className="block font-semibold">{reservation.customer_name}</span>
                        <span className="text-sm text-slate-600">{reservation.time} · {reservation.party_size} guests
                          {reservation.table_numbers.length > 0 ? ` · Table${reservation.table_numbers.length === 1 ? "" : "s"} ${reservation.table_numbers.join(", ")}` : ""}
                          {reservation.temporary_table_numbers.length > 0 ? ` · Temp ${reservation.temporary_table_numbers.join(", ")}` : ""}
                        </span>
                      </span>
                      <span className={`rounded-full px-3 py-1 text-xs font-bold ${reservation.state === "late" ? "bg-red-100 text-red-800" : reservation.state === "arrived" ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-700"}`}>
                        {reservation.state === "late" ? "Late" : reservation.state === "arrived" ? "Arrived" : "Upcoming"}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
        {!boardOnly && !reservationOnly && (
        <>
        {(tablesQuery.isError || sessionsQuery.isError || upcomingReservationsQuery.isError) && <p className="rounded bg-red-50 p-3 text-sm text-red-800">Unable to load dining tables, sessions, or upcoming reservations.</p>}
        {!boardOnly && completedTransaction && (
          <section className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-sm font-bold uppercase text-emerald-800">Checkout complete</p>
                <h2 className="text-lg font-black text-slate-950">Table {completedTransaction.dining_session.table.table_number}</h2>
                <p className="text-sm text-slate-700">
                  {shortRef(completedTransaction.transaction_number)} · {formatTime(completedTransaction.created_at)} · paid {money(completedTransaction.total)}
                </p>
              </div>
              <div className="flex gap-2">
                <ActionButton
                  tone="muted"
                  onClick={() => printCheckoutReceipt(
                    completedTransaction,
                    getTableNumbers(completedTransaction.dining_session.table.table_number)
                  )}
                >
                  Print receipt
                </ActionButton>
                <ActionButton tone="muted" onClick={() => setCompletedTransaction(null)}>Dismiss</ActionButton>
              </div>
            </div>
          </section>
        )}
        {!boardOnly && !kitchenOnly && lastCommittedOrder && (
          <section aria-label="Last committed order" className="rounded-xl border border-emerald-300 bg-emerald-50 p-4 shadow-sm">
            <p className="font-semibold">
              Saved order {shortRef(lastCommittedOrder.order_number)} · Table {lastCommittedOrder.table_number_snapshot ?? "—"}
            </p>
            {printError && <p role="alert" className="mt-1 text-sm text-amber-900">{printError}</p>}
            <ActionButton className="mt-2" tone="muted" onClick={reprintLastOrder}>Reprint</ActionButton>
          </section>
        )}
        {!boardOnly && !kitchenOnly && lastCommittedOrderId && lastCommittedOrderQuery.isLoading && (
          <p className="text-sm text-slate-600">Loading the saved order for reprint…</p>
        )}
        {!boardOnly && !kitchenOnly && lastCommittedOrderId && lastCommittedOrderQuery.isError && (
          <p role="alert" className="text-sm text-red-700">Unable to load the saved order for reprint.</p>
        )}

        <div className="grid gap-5">
          {!embedded && (
          <section className="space-y-5">
            <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-bold">Upcoming reservations</h2>
                <span className="text-xs text-slate-500">Today · select a reservation to seat</span>
              </div>
              {upcomingReservationsQuery.isLoading ? (
                <p className="text-sm text-slate-500">Loading reservations...</p>
              ) : (upcomingReservationsQuery.data ?? []).length === 0 ? (
                <p className="text-sm text-slate-500">No upcoming reservations today.</p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {orderedReservations.map((reservation) => (
                    <li key={reservation.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0">
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900">
                          {reservation.time} · {reservation.customer_name}
                        </p>
                        <p className="text-sm text-slate-600">
                          {reservation.party_size} guests
                          {reservation.table_numbers.length > 0 && ` · Table${reservation.table_numbers.length === 1 ? "" : "s"} ${reservation.table_numbers.join(", ")}`}
                          {reservation.temporary_table_numbers.length > 0 && ` · Temp ${reservation.temporary_table_numbers.join(", ")}`}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${
                          reservation.state === "late"
                            ? "bg-red-100 text-red-800"
                            : reservation.state === "arrived"
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-slate-100 text-slate-700"
                        }`}>
                          {reservation.state === "late" ? "Late" : reservation.state === "arrived" ? "Arrived" : "Upcoming"}
                        </span>
                        {reservation.state !== "arrived" && (
                          <ActionButton
                            disabled={runMutation.isPending || commitOrder.isPending}
                            onClick={() => {
                              if (window.confirm(`Seat ${reservation.customer_name} at the assigned table${reservation.table_numbers.length === 1 ? "" : "s"}?`)) {
                                runAction("post", `/api/pos/dining/reservations/${reservation.id}/seat`, {});
                              }
                            }}
                          >
                            Seat
                          </ActionButton>
                        )}
                      </div>
                      {temporaryTableReservationId === reservation.id && (
                        <div className="w-full rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
                          An assigned table is busy or unavailable. Add a temporary table for this reservation.
                          <button
                            className="ml-3 rounded bg-amber-800 px-3 py-1.5 font-bold text-white hover:bg-amber-900 disabled:opacity-50"
                            disabled={runMutation.isPending || commitOrder.isPending}
                            onClick={() => {
                              if (window.confirm(`Add a temporary table for ${reservation.customer_name} (${reservation.party_size} guests)?`)) {
                                runAction("post", `/api/pos/dining/reservations/${reservation.id}/temporary-table`, {});
                              }
                            }}
                          >
                            Add temporary table
                          </button>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <h2 className="mb-3 text-lg font-bold">Active tables</h2>
              <div className="grid gap-2">
                {(sessionsQuery.data ?? []).map((item) => (
                  <button
                    key={item.id}
                    className={`rounded-lg border p-3 text-left ${selectedSessionId === item.id ? "border-red-700 bg-red-50" : "border-slate-200 hover:bg-slate-50"}`}
                    disabled={runMutation.isPending || commitOrder.isPending}
                    onClick={() => {
                      if (
                        item.id !== selectedSessionId &&
                        hasDraftItems &&
                        !window.confirm("Switching tables will keep this unconfirmed cart. Continue?")
                      ) {
                        return;
                      }
                      if (item.id !== selectedSessionId) resetDraftForSessionChange();
                      setSelectedSessionId(item.id);
                      onSessionSelected?.(item.id);
                      setShowCheckout(false);
                    }}
                  >
                    <span className="font-bold">Table {item.table.table_number}</span>
                    <span className="ml-2 text-sm text-slate-600">{item.guests.length} guests · {item.orders.filter((order) => ["reserved", "prepared", "ready"].includes(order.status)).length} open tickets</span>
                  </button>
                ))}
                {!sessionsQuery.isLoading && (sessionsQuery.data ?? []).length === 0 && <p className="text-sm text-slate-500">No active table sessions.</p>}
              </div>
            </section>

            {!boardOnly && (
              <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <h2 className="mb-2 text-lg font-bold">Kitchen queue</h2>
                <p className="mb-3 text-sm text-slate-500">{currentOrders.length} tickets waiting for preparation, readiness, or release.</p>
              </section>
            )}
          </section>
          )}

          <section className="space-y-5">
            {!embedded && (
            <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold">Table board</h2>
                  <p className="text-xs text-slate-500">Choose a free table for a walk-in. Reservations hold their assigned tables.</p>
                </div>
              </div>
              <div className="pos-table-status-layout">
                {tableBoardSections.map((section, sectionIndex) => (
                  <section
                    key={section.status}
                    aria-label={`${section.title} tables`}
                    className={`pos-table-status-section ${sectionIndex < 2 ? "is-primary" : ""}`}
                  >
                    <header className="pos-table-status-heading">
                      <h3>{section.title}</h3>
                      <span>{section.tables.length}</span>
                    </header>
                    <div className="pos-table-grid">
                      {section.tables.map((table) => {
                        const reservation = reservationsByTableNumber.get(table.table_number);
                        const groupNumbers = table.combined_table_numbers?.length
                          ? table.combined_table_numbers
                          : [table.table_number];
                        const stateStyle = section.status === "available"
                          ? "border-emerald-300 bg-emerald-50 text-emerald-950"
                          : section.status === "occupied"
                            ? "border-red-300 bg-red-50 text-red-950"
                            : section.status === "reserved"
                              ? "border-amber-300 bg-amber-50 text-amber-950"
                              : "border-slate-300 bg-slate-100 text-slate-800";
                        return (
                          <article
                            key={table.id}
                            aria-label={`Table ${table.table_number}, ${section.title}`}
                            draggable={canDragTable(table)}
                            onDragStart={(event) => handleTableDragStart(event, table)}
                            onDragEnd={() => {
                              setDraggingTableId(null);
                              setDropTargetTableId(null);
                            }}
                            onDragOver={(event) => handleTableDragOver(event, table)}
                            onDragLeave={() => setDropTargetTableId((current) => current === table.id ? null : current)}
                            onDrop={(event) => handleTableDrop(event, table)}
                            className={`pos-table-seating-card rounded-lg border p-3 ${stateStyle} ${groupNumbers.length > 1 ? "is-combined" : ""} ${dropTargetTableId === table.id ? "is-drop-target" : ""}`}
                          >
                            <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
                              <div className="min-w-0 flex-1">
                                <h4 className="font-bold">
                                  {groupNumbers.length > 1 ? `Tables ${groupNumbers.join(" + ")}` : `Table ${table.table_number}`}
                                  {reservation?.temporary_table_numbers.includes(table.table_number) && (
                                    <span className="ml-2 rounded bg-slate-800 px-1.5 py-0.5 text-xs text-white">Temp</span>
                                  )}
                                </h4>
                                <p className="text-sm">
                                  {table.combined_capacity ?? table.capacity} seats · {section.title}
                                </p>
                                {reservation && (
                                  <p className="mt-1 text-xs">
                                    {reservation.customer_name} · {reservation.time} · {reservation.state === "late" ? "Late" : reservation.state === "arrived" ? "Arrived" : "Upcoming"}
                                  </p>
                                )}
                                {table.active_session && (
                                  <div className="mt-2 flex flex-wrap gap-1.5 text-xs font-semibold">
                                    <span className="rounded bg-slate-800 px-2 py-1 text-white">
                                      Order ID {table.active_session.display_order_id ?? "—"}
                                    </span>
                                    <span className="rounded bg-blue-100 px-2 py-1 text-blue-900">
                                      {reservation?.customer_name ? `Booked · ${reservation.customer_name}` : "Walk-in"}
                                    </span>
                                    <span className="rounded bg-violet-100 px-2 py-1 text-violet-900">
                                      {getTableOrderTypeLabel(table.active_session)}
                                    </span>
                                  </div>
                                )}
                              </div>
                              {activeUnlimitedTableIds.has(table.id) && (
                                <span className="max-w-full whitespace-normal rounded bg-violet-800 px-2 py-1 text-xs font-bold text-white">Unlimited running</span>
                              )}
                            </div>
                          </article>
                        );
                      })}
                      {section.tables.length === 0 && (
                        <p className="rounded border border-dashed p-4 text-sm text-slate-500">No tables.</p>
                      )}
                    </div>
                  </section>
                ))}
              </div>
                </section>
                )}
                {!session ? (
              <section className="grid min-h-64 place-items-center rounded-xl border border-dashed border-slate-300 bg-white p-6 text-center text-slate-500">
                Select an active table to prepare and confirm orders or check out.
              </section>
            ) : (
              <>
                <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-bold uppercase text-red-700">Active dining session</p>
                      <h2 className="text-2xl font-black">Table {session.table.table_number}</h2>
                      <p className="text-sm text-slate-500">{session.guests.length} recorded guest record(s) · session {session.id.slice(-8)}</p>
                    </div>
                  </div>
                  <p className="mt-3 text-sm text-slate-600">
                    Guest records remain available for legacy order attribution. Enter the actual headcount at bill-out.
                  </p>
                </section>

                <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                    <h2 className="text-lg font-bold">Dine-in order</h2>
                    {!embedded && <div aria-label="Order carts" className="flex flex-wrap gap-2" role="group">
                      <button
                        aria-pressed={orderType === "ala_carte"}
                        className={`rounded border px-3 py-2 text-sm font-bold ${orderType === "ala_carte" ? "border-slate-900 bg-slate-900 text-white" : "border-slate-300 bg-white"}`}
                        disabled={orderControlsDisabled}
                        onClick={() => {
                          changeOrderType("ala_carte");
                        }}
                      >
                        A la carte ({aLaCarteDraftItems.length})
                      </button>
                      <button
                        aria-pressed={orderType === "unlimited"}
                        className={`rounded border px-3 py-2 text-sm font-bold ${orderType === "unlimited" ? "border-violet-900 bg-violet-900 text-white" : "border-slate-300 bg-white"}`}
                        disabled={orderControlsDisabled}
                        onClick={() => {
                          changeOrderType("unlimited");
                        }}
                      >
                        Unlimited ({unlimitedDraftItems.length})
                      </button>
                    </div>}
                  </div>
                  {orderType === "unlimited" && (
                    <div className="mb-3 flex flex-wrap items-end gap-2">
                      {activeUnlimited ? (
                        <div className="flex flex-wrap items-center gap-2 rounded bg-amber-50 p-2 text-sm">
                          <span>
                            {activeUnlimited.pax_count} covers × {money(Number(activeUnlimited.price_per_pax))} ·
                            {activeUnlimited.first_round_at ? ` started ${formatTime(activeUnlimited.first_round_at)} · ends ${formatTime(activeUnlimited.ends_at)}` : " timer not started"}
                          </span>
                          {!activeUnlimited.first_round_at && (
                            <ActionButton
                              tone="muted"
                              disabled={runMutation.isPending || unlimitedSettingsQuery.isLoading || unlimitedSettingsQuery.isError}
                              onClick={() => runAction(
                                "post",
                                `/api/pos/dining/sessions/${session.id}/unlimited-sessions`,
                                { paxCount: activeUnlimited.pax_count }
                              )}
                            >
                              Start timer
                            </ActionButton>
                          )}
                          <UnlimitedTimer
                            firstRoundAt={activeUnlimited.first_round_at}
                            endsAt={activeUnlimited.ends_at}
                          />
                          <div className="grid gap-1">
                            <ActionButton
                              tone="muted"
                              disabled={runMutation.isPending || unlimitedSettingsQuery.isLoading || unlimitedSettingsQuery.isError || !unlimitedSettingsQuery.data}
                              onClick={() => {
                                const minutes = unlimitedSettingsQuery.data?.extension_minutes;
                                if (minutes && window.confirm(`Extend this Unlimited session by ${minutes} minutes? There is no fee.`)) {
                                  runAction("post", `/api/pos/dining/unlimited-sessions/${activeUnlimited.id}/extend`);
                                }
                              }}
                            >
                              Extend session
                            </ActionButton>
                            <span className="text-xs">Adds {unlimitedSettingsQuery.data?.extension_minutes ?? "—"} minutes · no fee</span>
                          </div>
                          <select className="h-9 rounded border border-slate-300 px-2" value={leftoverProductId} onChange={(event) => setLeftoverProductId(event.target.value)}>
                            <option value="">Leftover item (optional)</option>
                            {(productsQuery.data ?? []).filter((item) => item.is_available && item.is_included).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                          </select>
                          <input className="h-9 w-20 rounded border border-slate-300 px-2" type="number" inputMode="numeric" enterKeyHint="done" min={0} value={leftoverQuantity} onChange={(event) => setLeftoverQuantity(Number(event.target.value))} onKeyDown={blurPosInputOnEnter} />
                          <ActionButton tone="muted" disabled={runMutation.isPending} onClick={() => {
                            const leftovers = leftoverProductId && leftoverQuantity > 0
                              ? [{ productId: leftoverProductId, quantity: leftoverQuantity }]
                              : [];
                            runAction("post", `/api/pos/dining/unlimited-sessions/${activeUnlimited.id}/end`, { leftovers });
                          }}>End Unlimited</ActionButton>
                        </div>
                      ) : (
                        <>
                          {!embedded && <label className="grid gap-1 text-sm">Unlimited headcount
                            <input
                              className="h-10 w-32 rounded border border-slate-300 px-2"
                              type="number"
                              inputMode="numeric"
                              enterKeyHint="done"
                              min={1}
                              max={100}
                              step={1}
                              value={packageCovers}
                              onChange={(event) => setDineHeadcount(Number(event.target.value))}
                              onKeyDown={blurPosInputOnEnter}
                            />
                          </label>}
                          {unlimitedSettingsQuery.isError && <p className="text-sm text-red-700">Unlimited pricing could not be loaded.</p>}
                          <ActionButton
                            disabled={runMutation.isPending || unlimitedSettingsQuery.isLoading || unlimitedSettingsQuery.isError || !Number.isInteger(packageCovers) || packageCovers < 1 || packageCovers > 100}
                            onClick={() => runAction("post", `/api/pos/dining/sessions/${session.id}/unlimited-sessions`, { paxCount: packageCovers })}
                          >
                            Start session
                          </ActionButton>
                        </>
                      )}
                    </div>
                  )}
                  {productsQuery.isError && (
                    <p role="alert" className="mb-3 text-sm text-red-700">Current product prices and cart rules could not be loaded. Reload products before preparing this order.</p>
                  )}
                  <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_120px_auto]">
                      <label className="grid gap-1 text-sm font-medium text-slate-700">
                        Product
                        <select className="h-10 min-w-0 rounded border border-slate-300 px-2" value={productId} disabled={orderControlsDisabled} onChange={(event) => setProductId(event.target.value)}>
                          <option value="">Select product</option>
                          {availableProducts.map((item) => (
                            <option key={item.id} value={item.id}>
                              {item.name} · {orderType === "unlimited" && cartUnitPrice(item, orderType) === 0 ? "Included" : money(cartUnitPrice(item, orderType))}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="grid gap-1 text-sm font-medium text-slate-700">
                        Qty
                        <input className="h-10 rounded border border-slate-300 px-2" type="number" inputMode="numeric" enterKeyHint="done" min={1} step={1} value={quantity} disabled={orderControlsDisabled} onChange={(event) => setQuantity(Number(event.target.value))} onKeyDown={blurPosInputOnEnter} />
                      </label>
                      <button className="mt-auto h-10 rounded border border-slate-300 px-3 font-bold hover:bg-slate-50 disabled:opacity-50" disabled={orderControlsDisabled} onClick={addDraftItem}>Add item</button>
                  </div>
                  {draftItems.length > 0 && (
                    <div className="mt-4 rounded-lg bg-slate-50 p-3">
                      <ul className="space-y-2 text-sm">
                        {draftItems.map((item, index) => (
                          <li key={`${item.productId}-${index}`} className="flex items-center justify-between gap-2">
                            <span>
                              {item.quantity} × {productsById.get(item.productId)?.name ?? item.productId}
                              {productsById.get(item.productId) && (
                                orderType === "unlimited" && cartUnitPrice(productsById.get(item.productId)!, orderType) === 0
                                  ? " · Included"
                                  : ` · ${money(cartUnitPrice(productsById.get(item.productId)!, orderType))} each`
                              )}
                            </span>
                            <button className="text-red-700 underline disabled:opacity-50" disabled={orderControlsDisabled} onClick={() => {
                              writeDraftItems(cartKey, draftItems.filter((_, itemIndex) => itemIndex !== index));
                              setOrderReview(null);
                            }}>Remove</button>
                          </li>
                        ))}
                      </ul>
                      <ActionButton
                        className="mt-3"
                        disabled={orderControlsDisabled}
                        onClick={reviewDraftOrder}
                      >
                        Review order
                      </ActionButton>
                    </div>
                  )}
                  {orderReview && (
                    <section aria-label="Order confirmation" className="mt-4 rounded-lg border-2 border-slate-300 bg-white p-4" data-testid="order-review">
                      <h3 className="text-lg font-bold">Confirm {orderReview.orderType === "unlimited" ? "Unlimited" : "a la carte"} order · Table {orderReview.tableNumber}</h3>
                      <p className="mb-3 text-sm text-slate-600">Check the complete item and price list. Stock is deducted once when you confirm and print.</p>
                      <ul className="divide-y divide-slate-200">
                        {orderReview.items.map((item, index) => (
                          <li key={`${item.productId}-${index}`} className="flex justify-between gap-3 py-2 text-sm">
                            <span>{item.quantity} × {item.name} at {orderReview.orderType === "unlimited" && item.expectedUnitPrice === 0 ? "Included" : money(item.expectedUnitPrice)}</span>
                            <span className="font-semibold">{money(item.quantity * item.expectedUnitPrice)}</span>
                          </li>
                        ))}
                      </ul>
                      <p className="mt-3 text-right font-bold">
                        Total: {money(orderReview.items.reduce((sum, item) => sum + item.quantity * item.expectedUnitPrice, 0))}
                      </p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <ActionButton tone="muted" disabled={orderControlsDisabled} onClick={() => setOrderReview(null)}>Edit cart</ActionButton>
                        <ActionButton disabled={orderControlsDisabled} onClick={confirmAndPrint}>
                          {commitOrder.isPending ? "Committing..." : "Confirm & Print"}
                        </ActionButton>
                      </div>
                    </section>
                  )}
                </section>

                {showCheckout ? (
                  <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-lg font-bold">Table bill</h2>
                      <button className="text-sm font-semibold text-slate-600 underline" onClick={() => setShowCheckout(false)}>Close</button>
                    </div>
                    <div className="mt-3 grid gap-3 sm:grid-cols-2">
                      <label className="grid gap-1 text-sm font-semibold">
                        Total guests at this table
                        <input
                          aria-label="Total guests at this table"
                          className="h-10 rounded border border-slate-300 px-3"
                          type="number"
                          inputMode="numeric"
                          enterKeyHint="done"
                          min="1"
                          step="1"
                          value={checkoutGuestCount}
                          onChange={(event) => setCheckoutGuestCount(event.target.value)}
                          onKeyDown={blurPosInputOnEnter}
                        />
                      </label>
                      <label className="grid gap-1 text-sm font-semibold">
                        Senior/PWD guests
                        <input
                          aria-label="Senior/PWD guests"
                          className="h-10 rounded border border-slate-300 px-3"
                          type="number"
                          inputMode="numeric"
                          enterKeyHint="done"
                          min="0"
                          max={checkoutHeadcountValid ? checkoutGuestCountValue : undefined}
                          step="1"
                          value={checkoutSeniorPwdCount}
                          onChange={(event) => setCheckoutSeniorPwdCount(event.target.value)}
                          onKeyDown={blurPosInputOnEnter}
                        />
                      </label>
                    </div>
                    <p className="mt-2 text-xs text-slate-600">
                      The configured Senior/PWD discount is calculated only from a-la-carte orders and uses the total guests entered here. Unlimited charges are excluded.
                    </p>
                    {!checkoutHeadcountValid && (
                      <p className="mt-2 text-sm text-amber-800" role="status">
                        Enter at least 1 total guest and no more senior/PWD guests than the total.
                      </p>
                    )}
                    {checkoutPreviewQuery.isLoading && <p className="py-4 text-sm text-slate-500">Checking kitchen and package status...</p>}
                    {checkoutPreviewQuery.isError && <p className="py-3 text-sm text-red-700">{errorMessage(checkoutPreviewQuery.error)}</p>}
                    {checkoutPreviewQuery.data && <CheckoutBill
                      preview={checkoutPreviewQuery.data}
                      cashReceived={cashReceived}
                      onCashReceived={setCashReceived}
                      pending={runMutation.isPending}
                      onPay={() => runAction("post", `/api/pos/dining/sessions/${session.id}/checkout`, {
                        paymentMethod: "cash",
                        guestCount: checkoutGuestCountValue,
                        seniorPwdCount: checkoutSeniorPwdCountValue,
                        cashReceived: Number(cashReceived || 0)
                      })}
                    />}
                  </section>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                    <p className="text-sm text-slate-600">Legacy kitchen tickets must be released or cancelled. Committed orders are included automatically; end all Unlimited packages before checkout.</p>
                    <div className="flex flex-col items-end gap-1">
                      {hasDraftItems && <p className="text-xs text-amber-800">Confirm or remove both draft carts before checkout.</p>}
                      <ActionButton disabled={runMutation.isPending || hasDraftItems} onClick={() => setShowCheckout(true)}>Review bill</ActionButton>
                    </div>
                  </div>
                )}
              </>
            )}
          </section>
        </div>
        </>
        )}
        <Dialog
          open={addTableOpen}
          title="Add table"
          onClose={() => setAddTableOpen(false)}
        >
          <form
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              runAction("post", "/api/pos/dining/tables", { capacity: Number(newTableCapacity) });
            }}
          >
            <label className="grid gap-1 text-sm font-semibold text-slate-700">
              Seats
              <input
                aria-label="New table seats"
                className="h-10 rounded border border-slate-300 px-3"
                type="number"
                inputMode="numeric"
                enterKeyHint="done"
                min={1}
                max={100}
                step={1}
                required
                value={newTableCapacity}
                onChange={(event) => setNewTableCapacity(event.target.value)}
                onKeyDown={blurPosInputOnEnter}
              />
            </label>
            <p className="text-xs text-slate-500">A table number will be assigned automatically.</p>
            <div className="flex justify-end gap-2">
              <ActionButton type="button" tone="muted" onClick={() => setAddTableOpen(false)}>Cancel</ActionButton>
              <ActionButton
                type="submit"
                disabled={runMutation.isPending || !Number.isInteger(Number(newTableCapacity)) || Number(newTableCapacity) < 1 || Number(newTableCapacity) > 100}
              >
                {runMutation.isPending ? "Adding..." : "Add table"}
              </ActionButton>
            </div>
          </form>
        </Dialog>
        <Dialog
          open={Boolean(tableAvailabilitySelection)}
          title={tableAvailabilitySelection
            ? (tableAvailabilitySelection.table.combined_table_numbers?.length ?? 1) > 1
              ? `Tables ${(tableAvailabilitySelection.table.combined_table_numbers ?? []).join(" + ")}`
              : `Table ${tableAvailabilitySelection.table.table_number}`
            : "Table availability"}
          onClose={() => setTableAvailabilitySelection(null)}
          panelClassName="max-w-sm"
        >
          {tableAvailabilitySelection && (
            <div className="grid gap-4">
              <p className="text-sm text-slate-600">
                {tableAvailabilitySelection.status === "available"
                  ? "Mark this table unavailable?"
                  : "Mark this table available?"}
                {(tableAvailabilitySelection.table.combined_table_numbers?.length ?? 1) > 1
                  ? " This applies to every table in the group."
                  : ""}
              </p>
              <div className="flex flex-wrap justify-end gap-2">
                {tableAvailabilitySelection.status === "available" && (
                  <>
                    <ActionButton
                      tone="muted"
                      disabled={runMutation.isPending}
                      onClick={() => runAction(
                        "patch",
                        `/api/pos/dining/tables/${tableAvailabilitySelection.table.id}/availability`,
                        { status: "unavailable" }
                      )}
                    >
                      Mark unavailable
                    </ActionButton>
                    {(tableAvailabilitySelection.table.combined_table_numbers?.length ?? 1) > 1 && (
                      <ActionButton
                        tone="muted"
                        disabled={runMutation.isPending}
                        onClick={() => runAction(
                          "post",
                          `/api/pos/dining/tables/${tableAvailabilitySelection.table.id}/uncombine`
                        )}
                      >
                        Uncombine
                      </ActionButton>
                    )}
                  </>
                )}
                {tableAvailabilitySelection.status === "unavailable" && (
                  <>
                    <ActionButton
                      tone="muted"
                      disabled={runMutation.isPending}
                      onClick={() => runAction(
                        "patch",
                        `/api/pos/dining/tables/${tableAvailabilitySelection.table.id}/availability`,
                        { status: "available" }
                      )}
                    >
                      Mark available
                    </ActionButton>
                    {(tableAvailabilitySelection.table.combined_table_numbers?.length ?? 1) > 1 && (
                      <p className="w-full text-right text-xs text-slate-500">
                        Uncombine is available only while the group is available.
                      </p>
                    )}
                  </>
                )}
                <ActionButton
                  tone="muted"
                  disabled={runMutation.isPending}
                  onClick={() => setTableAvailabilitySelection(null)}
                >
                  Close
                </ActionButton>
              </div>
            </div>
          )}
        </Dialog>
      </div>
    </MainContainer>
  );
}

function CheckoutBill({
  preview,
  cashReceived,
  onCashReceived,
  pending,
  onPay
}: {
  preview: CheckoutPreview;
  cashReceived: string;
  onCashReceived: (value: string) => void;
  pending: boolean;
  onPay: () => void;
}) {
  return (
    <div className="mt-3 space-y-2 text-sm">
      {preview.a_la_carte_lines.map((line, index) => (
        <BillLine
          key={`ala-${index}`}
          label={`${line.quantity} × ${line.name}`}
          amount={line.total_price}
        />
      ))}
      {preview.unlimited_order_lines.map((line, index) => (
        <BillLine key={`unlimited-order-${index}`} label={`Unlimited order · ${line.quantity} × ${line.name}`} amount={line.total_price} />
      ))}
      {preview.unlimited_lines.filter((line) => line.quantity > 0).map((line, index) => (
        <BillLine key={`unlimited-${index}`} label={`${line.name} · ${line.quantity} covers × ${money(line.unit_price)}`} amount={line.total_price} />
      ))}
      {preview.leftover_lines.map((line, index) => <BillLine key={`leftover-${index}`} label={`${line.name} · ${line.quantity}`} amount={line.total} />)}
      <div className="border-t border-dashed border-slate-300 pt-2">
        <BillLine label="Subtotal (tax not applied)" amount={preview.subtotal} />
        <BillLine
          label={`Senior/PWD discount (${preview.discounted_guest_count} of ${preview.guest_count} guests; ${preview.discount_rate_snapshot * 100}% of ${money(preview.discount_base_snapshot)} a-la-carte total)`}
          amount={-preview.discount_amount}
        />
        <BillLine label="Amount due" amount={preview.total} strong />
      </div>
      <label className="grid gap-1 pt-2 font-semibold">
        Cash received
        <input className="h-10 rounded border border-slate-300 px-3" type="number" inputMode="decimal" enterKeyHint="done" min={preview.total} step="0.01" value={cashReceived} onChange={(event) => onCashReceived(event.target.value)} onKeyDown={blurPosInputOnEnter} />
        <span>Change: {money(Math.max(Number(cashReceived) - preview.total, 0))}</span>
      </label>
      <ActionButton disabled={pending || Number(cashReceived) < preview.total} onClick={onPay}>Complete checkout</ActionButton>
    </div>
  );
}

function BillLine({ label, amount, strong = false }: { label: string; amount: number; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-3 ${strong ? "text-base font-black" : "text-slate-700"}`}>
      <span>{label}</span><span>{money(amount)}</span>
    </div>
  );
}

function printCheckoutReceipt(transaction: CheckoutTransaction, tableNumbers?: number[]) {
  return printReceiptDocument({
    key: `paid:${transaction.transaction_number}`,
    title: `Receipt ${transaction.transaction_number}`,
    content: renderPaidReceipt(transaction, { tableNumbers }),
    onError: (error) => {
      console.error("Table receipt printing failed", error);
      window.alert("The table receipt could not be prepared for printing.");
    }
  });
}

function ActionButton({
  children,
  onClick,
  type = "button",
  disabled = false,
  tone = "primary",
  className = ""
}: {
  children: React.ReactNode;
  onClick?: () => void;
  type?: "button" | "submit";
  disabled?: boolean;
  tone?: "primary" | "muted";
  className?: string;
}) {
  const toneClass = tone === "primary" ? "bg-red-700 text-white hover:bg-red-800" : "border border-slate-300 bg-white text-slate-800 hover:bg-slate-50";
  return (
    <button type={type} className={`min-h-10 rounded px-3 text-sm font-bold disabled:cursor-not-allowed disabled:opacity-50 ${toneClass} ${className}`} disabled={disabled} onClick={onClick}>
      {children}
    </button>
  );
}
