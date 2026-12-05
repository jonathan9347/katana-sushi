import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Banknote, Landmark, LoaderCircle, Printer, Smartphone } from "lucide-react";
import PaymentModal, { SeniorPwdDiscountFields } from "./PaymentModal";
import { PosCartKey, PosProduct, usePosCart, type CartItem } from "./store";
import { api } from "../../../lib/api";
import { getApiErrorMessage } from "../../../lib/errors";
import { retryIdempotentUpdate, runIdempotentRequest } from "../../../lib/safeApiRequest";
import { defaultSystemSettings, fetchSystemSettings, type SystemSettings } from "../../../lib/systemSettings";
import { useToast } from "../../../hooks/useToast";
import { formatDateTime, shortRef } from "../../../lib/display";
import { getPrintProfile } from "../../../print/printConfig";
import { renderBillSlip, renderPaidReceipt } from "../../../print/receiptTemplates";
import { Button } from "../../../components/ui/button";
import { Dialog } from "../../../components/ui/dialog";
import DiningService, {
  LAST_COMMITTED_ORDER_STORAGE_KEY,
  printDiningOrderSlip,
  saveOrderSlipPrintMetadata,
  type CommittedDiningOrder
} from "./DiningService";
import { printPlainLines, printReceiptDocument } from "./printLayout";
import UnlimitedTimer from "../../../components/pos/UnlimitedTimer";
import PosOrderBuilder from "./PosOrderBuilder";
import PosHeader from "./PosHeader";
import { usePosProductsQuery } from "./posQueries";
import NewCustomerFlowModal, {
  type NewCustomerPickupOrder,
  type NewCustomerReservation,
  type NewCustomerSelection
} from "./NewCustomerFlowModal";
import { blurPosInputOnEnter } from "./posInputKeyboard";
import "./PosPage.css";

type PosTransaction = {
  id: string;
  transaction_number: string;
  customer_name?: string | null;
  transaction_type: string;
  subtotal: number;
  tax: number;
  discount_amount?: number;
  discount_base_snapshot?: number | null;
  discount_rate_snapshot?: number | null;
  guest_count?: number | null;
  discount_guest_count?: number | null;
  total: number;
  payment_method: string;
  cash_received?: number | null;
  change_due?: number | null;
  created_at: string;
  charges?: Array<{
    quantity: number;
    unit_price: number;
    total_price: number;
    name_snapshot: string;
  }>;
  items: Array<{
    quantity: number;
    unit_price: number;
    total_price: number;
    selling_product: {
      name: string;
      kitchen_station?: "hot" | "roll" | null;
    };
  }>;
};

type PickupReceiptTransaction = PosTransaction;

type PickupOrder = NewCustomerPickupOrder;

type PosUnlimitedRoundItem = {
  id: string;
  quantity: number;
  selling_product: { name: string };
};

type PosUnlimitedRound = {
  id: string;
  round_number: number;
  pax_count: number | null;
  items: PosUnlimitedRoundItem[];
};

type PosUnlimitedSession = {
  id: string;
  pax_count: number;
  price_per_pax: number;
  status: string;
  created_at?: string;
  ends_at: string;
  first_round_at: string | null;
  extensions: Array<{ minutes: number; created_at: string }>;
  rounds?: PosUnlimitedRound[];
};

type PosDiningSession = {
  id: string;
  status: string;
  bill_printed_at?: string | null;
  bill_printed_guest_count?: number | null;
  bill_printed_senior_pwd_count?: number | null;
  table: { table_number: number };
  guests: Array<{ id: string }>;
  orders: Array<{
    id: string;
    order_number?: string;
    status: string;
    order_type: string;
    items: Array<{
      id: string;
      name_snapshot: string;
      quantity: number;
      unit_price: number | string;
      total_price: number | string;
    }>;
  }>;
  unlimited_sessions: PosUnlimitedSession[];
};

type DiningCheckoutPreview = {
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

function billOutPreviewQueryKey(sessionId: string, guestCount: number, seniorPwdCount: number) {
  return ["pos", "dining", "checkout-preview", sessionId, String(guestCount), String(seniorPwdCount)] as const;
}

async function fetchBillOutPreview(sessionId: string, guestCount: number, seniorPwdCount: number) {
  const response = await api.get<DiningCheckoutPreview>(
    `/api/pos/dining/sessions/${sessionId}/checkout-preview`,
    { params: { guestCount, seniorPwdCount } }
  );
  return response.data;
}

type BillPrintSnapshot = {
  guestCount: number;
  seniorPwdCount: number;
};

type BillPrintFields = Pick<
  PosDiningSession,
  "bill_printed_at" | "bill_printed_guest_count" | "bill_printed_senior_pwd_count"
>;

type PosTableBillSnapshot = {
  id: string;
  active_session: ({ id: string } & BillPrintFields) | null;
};

type UnlimitedPricingSettings = {
  price_per_person: number;
  extension_minutes: number;
};

type SelectionView = "menu" | "table-board" | "reservation-list";

function getStoredRole() {
  if (!localStorage.getItem("katana_token")) {
    return "staff";
  }

  return localStorage.getItem("katana_role")?.toLowerCase() ?? "staff";
}

function money(value: number) {
  return `PHP ${value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function currentCashierName() {
  try {
    const user = JSON.parse(localStorage.getItem("katana_user") ?? "{}") as { name?: unknown };
    return typeof user.name === "string" && user.name.trim() ? user.name.trim() : "Cashier";
  } catch {
    return "Cashier";
  }
}

function sumOrderLines(items: Array<{ total_price: number | string }>) {
  return items.reduce((sum, item) => sum + Number(item.total_price), 0);
}

function transactionOrderSlip(transaction: PosTransaction): CommittedDiningOrder {
  return {
    id: transaction.id,
    dining_session_id: "",
    order_number: transaction.transaction_number,
    table_number_snapshot: null,
    customer_name: transaction.customer_name ?? null,
    created_at: transaction.created_at,
    items: transaction.items.map((item, index) => ({
      id: `${transaction.id}-item-${index + 1}`,
      name_snapshot: item.selling_product.name,
      quantity: item.quantity,
      unit_price: item.unit_price,
      total_price: item.total_price,
      selling_product: { kitchen_station: item.selling_product.kitchen_station ?? null }
    }))
  };
}

const TAKEOUT_PENDING_CHECKOUT_STORAGE_KEY = "katana_pos_pending_takeout_checkout";

type PendingTakeoutCheckout = {
  transactionNumber: string;
  customerName: string;
  createdAt: string;
  items: CartItem[];
  slipsPrinted: boolean;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isStoredCartItem(value: unknown): value is CartItem {
  if (!isRecord(value) || !isRecord(value.product)) return false;
  const product = value.product;
  const station = product.kitchen_station;
  return typeof product.id === "string"
    && typeof product.name === "string"
    && typeof product.category === "string"
    && (typeof product.price === "number" || typeof product.price === "string")
    && Number.isFinite(Number(product.price))
    && (station === undefined || station === null || station === "hot" || station === "roll")
    && Number.isInteger(value.quantity)
    && Number(value.quantity) > 0
    && (value.diningOrderType === undefined || value.diningOrderType === "ala_carte" || value.diningOrderType === "unlimited");
}

function readPendingTakeoutCheckout(): { order: PendingTakeoutCheckout | null; error: string | null } {
  try {
    const stored = localStorage.getItem(TAKEOUT_PENDING_CHECKOUT_STORAGE_KEY);
    if (!stored) return { order: null, error: null };
    const value: unknown = JSON.parse(stored);
    if (
      !isRecord(value)
      || typeof value.transactionNumber !== "string"
      || typeof value.customerName !== "string"
      || typeof value.createdAt !== "string"
      || !Number.isFinite(Date.parse(value.createdAt))
      || typeof value.slipsPrinted !== "boolean"
      || !Array.isArray(value.items)
      || !value.items.every(isStoredCartItem)
    ) {
      return { order: null, error: "A saved takeout checkout could not be restored. Do not clear browser data; contact a manager." };
    }

    return {
      order: {
        transactionNumber: value.transactionNumber,
        customerName: value.customerName,
        createdAt: value.createdAt,
        items: value.items,
        slipsPrinted: value.slipsPrinted
      },
      error: null
    };
  } catch (error) {
    console.error("Unable to restore the saved takeout checkout", error);
    return { order: null, error: "A saved takeout checkout could not be restored. Do not clear browser data; contact a manager." };
  }
}

function createTakeoutTransactionNumber() {
  const date = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  return `KTN-${date}-${crypto.randomUUID().replace(/-/g, "").toUpperCase()}`;
}

function pendingTakeoutOrderSlip(pending: PendingTakeoutCheckout): CommittedDiningOrder {
  return {
    id: pending.transactionNumber,
    dining_session_id: "",
    order_number: pending.transactionNumber,
    table_number_snapshot: null,
    customer_name: pending.customerName || null,
    created_at: pending.createdAt,
    items: pending.items.map((item, index) => {
      const unitPrice = Number(item.product.price);
      return {
        id: `${pending.transactionNumber}-item-${index + 1}`,
        name_snapshot: item.product.name,
        quantity: item.quantity,
        unit_price: unitPrice,
        total_price: Number((unitPrice * item.quantity).toFixed(2)),
        selling_product: { kitchen_station: item.product.kitchen_station ?? null }
      };
    })
  };
}

export default function PosPage() {
  const [takeoutRestore] = useState(readPendingTakeoutCheckout);
  const [pendingTakeoutOrder, setPendingTakeoutOrder] = useState<PendingTakeoutCheckout | null>(takeoutRestore.order);
  const [takeoutPrintPending, setTakeoutPrintPending] = useState(false);
  const [takeoutRestoreError] = useState(takeoutRestore.error);
  const takeoutPrintInFlight = useRef(false);
  const takeoutCartRestored = useRef(false);
  const [customerType, setCustomerType] = useState<"new_customer" | "existing_table" | "pickup_customer">("new_customer");
  const [customerService, setCustomerService] = useState<"dine_in" | "takeout">("takeout");
  const [dineInEntryType, setDineInEntryType] = useState<"walk_in" | "reservation">("walk_in");
  const [selectionView, setSelectionView] = useState<SelectionView>("menu");
  const [newCustomerFlowOpen, setNewCustomerFlowOpen] = useState(false);
  const [newCustomerFlowMode, setNewCustomerFlowMode] = useState<"reservation" | "pickup" | null>(null);
  const [currentOrderPath, setCurrentOrderPath] = useState<string[]>([]);
  const [tableBoardPurpose, setTableBoardPurpose] = useState<"walk_in" | "existing_table" | "reservation">("walk_in");
  const [selectedTable, setSelectedTable] = useState<{
    id: string;
    number: number;
    tableIds: string[];
    tableNumbers: number[];
  } | null>(null);
  const [selectedReservation, setSelectedReservation] = useState<{
    id: string;
    name: string;
    time: string;
    partySize: number;
    tableNumbers: number[];
  } | null>(null);
  const [reservationTableSelection, setReservationTableSelection] = useState<
    Array<{ tableId: string; tableNumber: number; capacity: number }>
  >([]);
  const [selectedDiningSessionId, setSelectedDiningSessionId] = useState("");
  const [customerName, setCustomerName] = useState(() => takeoutRestore.order?.customerName ?? "");
  const [selectedPickupOrder, setSelectedPickupOrder] = useState<PickupOrder | null>(null);
  const [lastPickupReceipt, setLastPickupReceipt] = useState<PickupReceiptTransaction | null>(null);
  const [lastCommittedOrderId, setLastCommittedOrderId] = useState(
    () => localStorage.getItem(LAST_COMMITTED_ORDER_STORAGE_KEY)
  );
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [tableSessionOpen, setTableSessionOpen] = useState(false);
  const [returnToTableBoardAfterSessionClose, setReturnToTableBoardAfterSessionClose] = useState(false);
  const [pendingUnlimitedRoundId, setPendingUnlimitedRoundId] = useState<string | null>(null);
  const [pendingUnlimitedRoundSessionId, setPendingUnlimitedRoundSessionId] = useState<string | null>(null);
  const [pendingUnlimitedRoundGuestCount, setPendingUnlimitedRoundGuestCount] = useState(0);
  const [pendingUnlimitedRoundMetadata, setPendingUnlimitedRoundMetadata] = useState<{
    id: string;
    round_number: number;
    pax_count: number | null;
  } | null>(null);
  const [billOutOpen, setBillOutOpen] = useState(false);
  const [billOutStep, setBillOutStep] = useState<"bill" | "payment">("bill");
  const [billPrintPending, setBillPrintPending] = useState(false);
  const [billOutGuestCount, setBillOutGuestCount] = useState("1");
  const [billOutSeniorPwdCount, setBillOutSeniorPwdCount] = useState("0");
  const [billOutPaymentMethod, setBillOutPaymentMethod] = useState<"cash" | "gcash" | "bank_transfer">("cash");
  const [billOutCashReceived, setBillOutCashReceived] = useState("");
  const billOutCashInputRef = useRef<HTMLInputElement>(null);
  const [billOutApplyDiscount, setBillOutApplyDiscount] = useState(false);
  const [billOutMismatchWarning, setBillOutMismatchWarning] = useState("");
  const [orderPrintWarning, setOrderPrintWarning] = useState("");
  const [extendingUnlimited, setExtendingUnlimited] = useState(false);
  const role = getStoredRole();
  const allowed = role === "admin" || role === "cashier";
  const carts = usePosCart((state) => state.carts);
  const orderType = usePosCart((state) => state.dineOrderType);
  const headcount = usePosCart((state) => state.dineHeadcount);
  const addItemTo = usePosCart((state) => state.addItemTo);
  const clearCartFor = usePosCart((state) => state.clearCartFor);
  const decrementItemFrom = usePosCart((state) => state.decrementItemFrom);
  const removeItemFrom = usePosCart((state) => state.removeItemFrom);
  const selectCart = usePosCart((state) => state.selectCart);
  const setItemsFor = usePosCart((state) => state.setItemsFor);
  const setDineOrderType = usePosCart((state) => state.setDineOrderType);
  const setDineHeadcount = usePosCart((state) => state.setDineHeadcount);
  const draftKeys = usePosCart((state) => state.draftKeys);
  const rotateDraftKey = usePosCart((state) => state.rotateDraftKey);
  const queryClient = useQueryClient();
  const { toast } = useToast();

  useEffect(() => {
    if (takeoutRestoreError) console.error(takeoutRestoreError);
  }, [takeoutRestoreError]);

  useEffect(() => {
    if (!pendingTakeoutOrder || takeoutCartRestored.current) return;
    takeoutCartRestored.current = true;
    setItemsFor("takeout", pendingTakeoutOrder.items);
    setCustomerName(pendingTakeoutOrder.customerName);
    setCustomerService("takeout");
    setCustomerType("new_customer");
    setCurrentOrderPath(["Take-out", "Walk-in"]);
  }, [pendingTakeoutOrder, setItemsFor]);

  const productsQuery = usePosProductsQuery(allowed);

  const lastCommittedOrderQuery = useQuery({
    queryKey: ["pos", "dining", "committed-order", lastCommittedOrderId],
    queryFn: async () => {
      if (!lastCommittedOrderId) return null;
      const response = await api.get<{ order: CommittedDiningOrder }>(
        `/api/pos/dining/orders/${lastCommittedOrderId}`
      );
      return response.data.order;
    },
    enabled: allowed && Boolean(lastCommittedOrderId),
    retry: 1
  });

  const diningPollingPaused = tableSessionOpen || billOutOpen || paymentOpen || newCustomerFlowOpen;
  const diningSessionsQuery = useQuery({
    queryKey: ["pos", "dining", "sessions"],
    queryFn: async () => (await api.get<{ sessions: PosDiningSession[] }>("/api/pos/dining/sessions")).data.sessions,
    enabled: allowed && Boolean(selectedDiningSessionId || lastCommittedOrderQuery.data?.dining_session_id),
    refetchInterval: diningPollingPaused ? false : 12_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: false
  });

  const systemSettingsQuery = useQuery({
    queryKey: ["system-settings"],
    queryFn: fetchSystemSettings,
    enabled: allowed,
    retry: 1
  });

  const unlimitedSettingsQuery = useQuery({
    queryKey: ["admin", "unlimited", "settings"],
    queryFn: async () => {
      const response = await api.get<{ settings: UnlimitedPricingSettings }>("/api/admin/unlimited/settings");
      return response.data.settings;
    },
    enabled: allowed,
    retry: 1
  });

  const systemSettings = systemSettingsQuery.data ?? defaultSystemSettings;
  const isDineIn = customerType === "existing_table"
    || (customerType === "new_customer" && customerService === "dine_in");
  const isPickupCustomer = customerType === "pickup_customer";
  const customerPath = isPickupCustomer
    ? "pickup"
    : customerType === "existing_table"
      ? "existing_table"
      : customerService === "dine_in"
        ? dineInEntryType === "reservation" ? "reservation" : "dine_in_walk_in"
        : "takeout_walk_in";
  const tableSessionToolsId = selectedDiningSessionId || lastCommittedOrderQuery.data?.dining_session_id || "";
  const activeSession = customerType === "existing_table"
    ? diningSessionsQuery.data?.find(
        (session) => session.id === tableSessionToolsId && session.status === "active"
      ) ?? null
    : null;
  const activeUnlimitedSession = activeSession?.unlimited_sessions.find((session) => session.status === "active") ?? null;
  const latestCompletedUnlimitedSession = activeSession?.unlimited_sessions.find((session) => session.status === "completed") ?? null;
  const defaultBillOutGuestCount = Math.max(
    activeSession?.guests.length ?? 0,
    activeUnlimitedSession?.pax_count ?? 0,
    latestCompletedUnlimitedSession?.pax_count ?? 0,
    headcount,
    1
  );
  const hasCommittedTableOrders = activeSession?.orders.some((order) =>
    order.status === "committed" || order.status === "released"
  ) ?? false;
  const sessionRounds = activeSession?.unlimited_sessions.flatMap((unlimitedSession) => {
    let runningGuestCount: number | null = null;
    return [...(unlimitedSession.rounds ?? [])]
      .sort((left, right) => left.round_number - right.round_number)
      .map((round) => {
        if (round.round_number === 1) {
          runningGuestCount = round.pax_count;
        } else if (round.pax_count === null || runningGuestCount === null) {
          runningGuestCount = null;
        } else {
          runningGuestCount += round.pax_count;
        }

        const guestSummary = round.round_number === 1
          ? round.pax_count === null ? "Guests unknown" : `${round.pax_count} guests`
          : round.pax_count === null
            ? "Guests unknown"
            : `+${round.pax_count} guests · ${runningGuestCount === null ? "running total unknown" : `${runningGuestCount} total`}`;

        return { ...round, unlimitedSessionId: unlimitedSession.id, guestSummary };
      });
  }) ?? [];
  const aLaCarteSessionItems = activeSession?.orders
    .filter((order) => order.order_type === "ala_carte" && order.status !== "cancelled")
    .flatMap((order) => order.items) ?? [];
  const existingTableOrders = activeSession?.unlimited_sessions.length === 0
    ? activeSession.orders.filter((order) => order.order_type === "ala_carte")
    : [];
  const cartKey: PosCartKey = isDineIn
    ? "dine_in_ala_carte"
    : "takeout";
  const items = carts[cartKey];
  const hasUnlimitedItems = items.some((item) => item.diningOrderType === "unlimited");
  const unlimitedMenuScope = activeUnlimitedSession
    ? `session:${activeUnlimitedSession.id}`
    : isDineIn ? `cart:${draftKeys[cartKey]}` : null;
  const selectedReservationSeats = reservationTableSelection.reduce((total, table) => total + table.capacity, 0);
  const reservationTablesReady = reservationTableSelection.length > 0
    && Boolean(selectedReservation)
    && selectedReservationSeats >= (selectedReservation?.partySize ?? 0);
  const takeoutItems = carts.takeout;
  const orderStage = !isDineIn
    ? "order"
    : selectionView === "table-board" || selectionView === "reservation-list"
      ? "table"
      : items.length > 0 && !selectedTable
        ? "table"
        : items.length > 0 && selectedTable
          ? "print"
          : "order";

  useEffect(() => {
    selectCart(cartKey);
  }, [cartKey, selectCart]);

  const totals = useMemo(() => {
    const subtotal = items.reduce((sum, item) => sum + Number(item.product.price) * item.quantity, 0);

    return {
      subtotal,
      total: Number(subtotal.toFixed(2))
    };
  }, [items]);

  function addItem(product: PosProduct) {
    const compatibility = product.cart_compatibility;
    const cartItemType = isDineIn
      && orderType === "unlimited"
      && compatibility?.unlimited.allowed
      && (compatibility.unlimited.classification === "included_in_unlimited"
        || compatibility.unlimited.classification === "unlimited_only")
      ? "unlimited"
      : isDineIn ? "ala_carte" : undefined;
    addItemTo(cartKey, product, 1, cartItemType);
  }

  function removeItem(productId: string, diningOrderType?: "ala_carte" | "unlimited") {
    removeItemFrom(cartKey, productId, diningOrderType);
  }

  function decrementItem(productId: string, diningOrderType?: "ala_carte" | "unlimited") {
    decrementItemFrom(cartKey, productId, diningOrderType);
  }

  function savePendingTakeoutCheckout(order: PendingTakeoutCheckout | null) {
    if (order) {
      localStorage.setItem(TAKEOUT_PENDING_CHECKOUT_STORAGE_KEY, JSON.stringify(order));
    } else {
      localStorage.removeItem(TAKEOUT_PENDING_CHECKOUT_STORAGE_KEY);
    }
    setPendingTakeoutOrder(order);
  }

  const checkoutMutation = useMutation({
    mutationFn: async (input: {
      paymentMethod: "cash" | "gcash" | "bank_transfer";
      cashReceived?: number;
      applyDiscount: boolean;
      guestCount: number;
      seniorPwdCount: number;
      transactionNumber?: string;
    }) => {
      console.debug("Checkout submit", {
        itemCount: takeoutItems.length,
        hasToken: Boolean(localStorage.getItem("katana_token"))
      });
      const transactionNumber = input.transactionNumber;
      if (!transactionNumber) {
        throw new Error("The takeout payment reference is missing. Reopen checkout before trying again.");
      }
      const requestBody = {
        customerName,
        transactionNumber,
        transactionType: "takeout",
        paymentMethod: input.paymentMethod,
        cashReceived: input.cashReceived,
        applyDiscount: input.applyDiscount,
        guestCount: input.guestCount,
        seniorPwdCount: input.seniorPwdCount,
        items: takeoutItems.map((item) => ({
          productId: item.product.id,
          quantity: item.quantity,
          unitPrice: Number(item.product.price)
        }))
      };
      return runIdempotentRequest(
        async () => (await api.post<{ transaction: PosTransaction }>("/api/pos/transaction", requestBody)).data.transaction,
        async () => (await api.get<{ transaction: PosTransaction }>(
          `/api/pos/transactions/by-number/${encodeURIComponent(transactionNumber)}`
        )).data.transaction,
        "takeout payment"
      );
    },
    onSuccess: (transaction) => {
      toast("Payment completed.");
      printReceipt(transaction, systemSettings, (error) => {
        console.error("Takeout receipt printing failed", error);
        toast("Payment completed, but the receipt could not be printed. Check the printer and retry from transaction history.", "error");
      });
      setPaymentOpen(false);
      clearCurrentOrderPath(true);
      queryClient.invalidateQueries({ queryKey: ["inventory"] });
      queryClient.invalidateQueries({ queryKey: ["products"] });
      queryClient.invalidateQueries({ queryKey: ["pos", "transactions"] });
    },
    onError: (error) => {
      console.error("Checkout failed", error);
      toast(getApiErrorMessage(error, "Unable to complete payment."), "error");
    }
  });

  const startUnlimitedSessionMutation = useMutation({
    mutationFn: async (input: { sessionId: string; paxCount: number }) => {
      const response = await api.post<{ unlimited_session: PosUnlimitedSession }>(
        `/api/pos/dining/sessions/${input.sessionId}/unlimited-sessions`,
        { paxCount: input.paxCount }
      );
      return response.data.unlimited_session;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["pos", "dining", "sessions"] });
      toast("Unlimited session started.");
    },
    onError: (error) => toast(getApiErrorMessage(error, "Unable to start the Unlimited session."), "error")
  });

  const addUnlimitedRoundMutation = useMutation({
    mutationFn: async (input: {
      diningSessionId: string;
      unlimitedSessionId: string | null;
      basePaxCount: number;
      additionalGuests: number;
    }) => {
      let unlimitedSessionId = input.unlimitedSessionId;
      if (!unlimitedSessionId) {
        const prepared = await api.post<{ unlimited_session: PosUnlimitedSession }>(
          `/api/pos/dining/sessions/${input.diningSessionId}/unlimited-sessions`,
          { paxCount: input.basePaxCount, startTimer: false }
        );
        unlimitedSessionId = prepared.data.unlimited_session.id;
      }
      const response = await api.post<{
        round: { id: string; round_number: number; pax_count: number | null };
        unlimited_session: PosUnlimitedSession;
      }>(`/api/pos/dining/unlimited-sessions/${unlimitedSessionId}/rounds`, {
        additionalGuests: input.additionalGuests
      });
      return response.data;
    },
    onSuccess: ({ round, unlimited_session }) => {
      setPendingUnlimitedRoundId(round.id);
      setPendingUnlimitedRoundSessionId(unlimited_session.id);
      setPendingUnlimitedRoundGuestCount(round.pax_count ?? 0);
      setPendingUnlimitedRoundMetadata(round);
      setDineOrderType("unlimited");
      selectCart("dine_in_ala_carte");
      setTableSessionOpen(false);
      setReturnToTableBoardAfterSessionClose(false);
      setSelectionView("menu");
      queryClient.invalidateQueries({ queryKey: ["pos", "dining", "sessions"] });
      toast(`Round ${round.round_number} is ready. Add its products to the menu.`);
    },
    onError: (error) => toast(getApiErrorMessage(error, "Unable to add an Unlimited round."), "error")
  });

  const updateUnlimitedRoundGuestsMutation = useMutation({
    mutationFn: async (input: {
      unlimitedSessionId: string;
      roundId: string;
      additionalGuests: number;
    }) => {
      const response = await api.patch<{
        round: { id: string; round_number: number; pax_count: number | null };
      }>(
        `/api/pos/dining/unlimited-sessions/${input.unlimitedSessionId}/rounds/${input.roundId}/guests`,
        { additionalGuests: input.additionalGuests }
      );
      return response.data.round;
    },
    onSuccess: (round) => {
      setPendingUnlimitedRoundMetadata(round);
      queryClient.invalidateQueries({ queryKey: ["pos", "dining", "sessions"] });
    },
    onError: (error) => toast(getApiErrorMessage(error, "Unable to update additional guests."), "error")
  });

  const extendUnlimitedSessionMutation = useMutation({
    mutationFn: async (unlimitedSessionId: string) => {
      const response = await api.post<{ extension: { minutes: number }; session: PosUnlimitedSession }>(
        `/api/pos/dining/unlimited-sessions/${unlimitedSessionId}/extend`
      );
      return response.data;
    },
    onSuccess: ({ extension }) => {
      queryClient.invalidateQueries({ queryKey: ["pos", "dining", "sessions"] });
      toast(`Unlimited session extended by ${extension.minutes} minutes at no fee.`);
    },
    onError: (error) => toast(getApiErrorMessage(error, "Unable to extend the Unlimited session."), "error")
  });

  const endUnlimitedSessionMutation = useMutation({
    mutationFn: async (unlimitedSessionId: string) => {
      const response = await api.post(
        `/api/pos/dining/unlimited-sessions/${unlimitedSessionId}/end`,
        { leftovers: [] }
      );
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["pos", "dining", "sessions"] });
      queryClient.invalidateQueries({ queryKey: ["pos", "dining", "tables"] });
      queryClient.invalidateQueries({ queryKey: ["pos", "dining", "upcoming-reservations"] });
      toast("Unlimited session ended.");
    },
    onError: (error) => toast(getApiErrorMessage(error, "Unable to end the Unlimited session."), "error")
  });

  const billOutPreviewQuery = useQuery({
    queryKey: billOutPreviewQueryKey(
      tableSessionToolsId,
      Number(billOutGuestCount),
      Number(billOutSeniorPwdCount)
    ),
    queryFn: () => fetchBillOutPreview(
      tableSessionToolsId,
      Number(billOutGuestCount),
      Number(billOutSeniorPwdCount)
    ),
    staleTime: 30_000,
    enabled: billOutOpen
      && Boolean(activeSession)
      && Number.isInteger(Number(billOutGuestCount))
      && Number(billOutGuestCount) > 0
      && Number.isInteger(Number(billOutSeniorPwdCount))
      && Number(billOutSeniorPwdCount) >= 0
      && Number(billOutSeniorPwdCount) <= Number(billOutGuestCount)
  });
  useEffect(() => {
    if (!activeSession || !tableSessionToolsId) return;
    void queryClient.prefetchQuery({
      queryKey: billOutPreviewQueryKey(tableSessionToolsId, defaultBillOutGuestCount, 0),
      queryFn: () => fetchBillOutPreview(tableSessionToolsId, defaultBillOutGuestCount, 0),
      staleTime: 30_000
    });
  }, [
    activeSession?.id,
    activeSession?.guests.length,
    activeUnlimitedSession?.pax_count,
    defaultBillOutGuestCount,
    queryClient,
    tableSessionToolsId
  ]);
  const billOutHasDiscountableItems = (billOutPreviewQuery.data?.discount_base_snapshot ?? 0) > 0;

  const billOutMutation = useMutation({
    mutationFn: async (input: { billSlipTotal: number }) => {
      if (!activeSession) throw new Error("The active table session is no longer available.");
      const sessionId = activeSession.id;
      const body = {
          guestCount: Number(billOutGuestCount),
          seniorPwdCount: Number(billOutSeniorPwdCount),
          paymentMethod: billOutPaymentMethod,
          ...(billOutPaymentMethod === "cash" ? { cashReceived: Number(billOutCashReceived) } : {})
      };
      const result = await runIdempotentRequest(
        async () => (await api.post<{ transaction: PosTransaction; replayed: boolean }>(
          `/api/pos/dining/sessions/${sessionId}/checkout`,
          body
        )).data,
        async () => (await api.get<{ transaction: PosTransaction; replayed: boolean }>(
          `/api/pos/dining/sessions/${sessionId}/checkout-result`
        )).data,
        "table checkout"
      );
      return { ...result, billSlipTotal: input.billSlipTotal };
    },
    onSuccess: ({ transaction, billSlipTotal }) => {
      const tableNumber = activeSession?.table.table_number ?? selectedTable?.number;
      printReceipt(transaction, systemSettings, (error) => {
        console.error("Bill-out receipt printing failed", error);
        toast("The table bill was completed, but the receipt could not be printed.", "error");
      });
      setBillOutOpen(false);
      setBillOutStep("bill");
      clearCurrentOrderPath();
      setSelectedDiningSessionId("");
      setPendingUnlimitedRoundId(null);
      setPendingUnlimitedRoundSessionId(null);
      setPendingUnlimitedRoundGuestCount(0);
      setPendingUnlimitedRoundMetadata(null);
      setTableSessionOpen(false);
      queryClient.invalidateQueries({ queryKey: ["pos", "dining", "sessions"] });
      queryClient.invalidateQueries({ queryKey: ["pos", "dining", "tables"] });
      queryClient.invalidateQueries({ queryKey: ["pos", "dining", "upcoming-reservations"] });
      queryClient.invalidateQueries({ queryKey: ["pos", "transactions"] });
      queryClient.invalidateQueries({ queryKey: ["inventory"] });
      queryClient.invalidateQueries({ queryKey: ["products"] });
      toast(`Payment complete, Table ${tableNumber ?? ""} is free`);
      if (Math.round(Number(transaction.total) * 100) !== Math.round(billSlipTotal * 100)) {
        setBillOutMismatchWarning(
          `Bill slip total ${money(billSlipTotal)} differs from charged total ${money(Number(transaction.total))} on ${shortRef(transaction.transaction_number)}.`
        );
      } else {
        setBillOutMismatchWarning("");
      }
    },
    onError: (error) => {
      toast(getApiErrorMessage(error, "Unable to complete the table bill."), "error");
    }
  });

  const billPrintedMutation = useMutation({
    mutationFn: async (input: {
      sessionId: string;
      guestCount: number;
      seniorPwdCount: number;
      billTotal: number;
    }) => {
      const url = `/api/pos/dining/sessions/${input.sessionId}/bill-printed`;
      const body = {
          guestCount: input.guestCount,
          seniorPwdCount: input.seniorPwdCount,
          billTotal: input.billTotal
      };
      const response = await retryIdempotentUpdate(async () =>
        api.post<{
          session: {
            bill_printed_at: string;
            bill_printed_guest_count: number;
            bill_printed_senior_pwd_count: number;
          };
        }>(url, body)
      );
      return {
        sessionId: input.sessionId,
        fields: {
          bill_printed_at: response.data.session.bill_printed_at,
          bill_printed_guest_count: response.data.session.bill_printed_guest_count,
          bill_printed_senior_pwd_count: response.data.session.bill_printed_senior_pwd_count
        } satisfies BillPrintFields
      };
    },
    onSuccess: async ({ sessionId, fields }) => {
      updateBillPrintSnapshot(sessionId, fields);
      setBillOutStep("payment");
      toast("Bill printed");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["pos", "dining", "sessions"] }),
        queryClient.invalidateQueries({ queryKey: ["pos", "dining", "tables"] })
      ]);
    },
    onError: (error) => {
      toast(getApiErrorMessage(error, "Bill printed, but checkout could not be saved. Check the connection and retry."), "error");
    },
    onSettled: () => {
      setBillPrintPending(false);
    }
  });

  const pickupCompletionMutation = useMutation({
    mutationFn: async (input: {
      payment: {
        paymentMethod?: "cash";
        cashReceived?: number;
        applyDiscount?: boolean;
        guestCount?: number;
        seniorPwdCount?: number;
      };
      shouldPrint: boolean;
    }) => {
      if (!selectedPickupOrder) {
        throw new Error("Select a preparing or ready pickup order first.");
      }
      const orderNumber = selectedPickupOrder.order_number;
      const url = `/api/pos/pickup-orders/${encodeURIComponent(orderNumber)}/complete`;
      const body = selectedPickupOrder.payment_status === "paid" ? {} : input.payment;
      const result = await runIdempotentRequest(
        async () => (await api.post<{ order: PickupOrder; transaction: PickupReceiptTransaction }>(url, body)).data,
        async () => (await api.get<{ order: PickupOrder; transaction: PickupReceiptTransaction }>(
          `/api/pos/pickup-orders/${encodeURIComponent(orderNumber)}/completion`
        )).data,
        "pickup completion"
      );
      return { ...result, shouldPrint: input.shouldPrint };
    },
    onSuccess: ({ transaction, shouldPrint }) => {
      if (shouldPrint) {
        toast("Pickup order completed. Receipt sent to print.");
        const orderSlipStarted = printDiningOrderSlip(transactionOrderSlip(transaction), false, {
          cashierName: currentCashierName(),
          orderType: "PICKUP",
          customerName: transaction.customer_name,
          paperSize: systemSettings.receipt_paper_size,
          onError: (error) => {
            console.error("Pickup order slip printing failed", error);
            toast("Pickup order completed, but the order slip could not be printed.", "error");
          },
          onUnassignedStation: (itemCount) => toast(
            `${itemCount} item${itemCount === 1 ? "" : "s"} ${itemCount === 1 ? "has" : "have"} no kitchen station. Set the station in Menu products.`,
            "warning"
          ),
          onAfterPrint: (slipCount) => toast(
            slipCount === 1 ? "Order slip printed" : `${slipCount} order slips printed`
          )
        });
        if (!orderSlipStarted) toast("The pickup order slip is already being printed.", "error");
        printReceipt(transaction, systemSettings, (error) => {
          console.error("Pickup receipt printing failed", error);
          toast("Pickup order completed, but the receipt could not be printed. Use Print Receipt to retry.");
        });
      } else {
        toast("Pickup order completed. Use Print Receipt to print the receipt.");
      }
      setPaymentOpen(false);
      setSelectedPickupOrder(null);
      setSelectionView("menu");
      setLastPickupReceipt(transaction);
      queryClient.invalidateQueries({ queryKey: ["pos", "pickup-orders"] });
      queryClient.invalidateQueries({ queryKey: ["inventory"] });
      queryClient.invalidateQueries({ queryKey: ["products"] });
    },
    onError: (error) => {
      toast(getApiErrorMessage(error, "Unable to complete this pickup order."), "error");
      queryClient.invalidateQueries({ queryKey: ["pos", "pickup-orders"] });
    }
  });

  const dineInConfirmationMutation = useMutation({
    mutationFn: async (input: {
      selection:
        | { type: "session"; sessionId: string }
        | { type: "table"; tableId: string }
        | { type: "reservation"; reservationId: string; tableIds: string[] };
      orderType: "ala_carte" | "unlimited";
      unlimitedRoundId: string | null;
      paxCount?: number;
    }) => {
      const idempotencyKey = draftKeys[cartKey];
      const body = {
          selection: input.selection,
          idempotencyKey,
          orderType: input.orderType,
          ...(input.orderType === "unlimited" ? { paxCount: input.paxCount } : {}),
          ...(input.unlimitedRoundId
            ? { unlimitedRoundId: input.unlimitedRoundId }
            : {}),
          items: items.map((item) => {
            const itemOrderType = item.diningOrderType ?? "ala_carte";
            return {
              productId: item.product.id,
              quantity: item.quantity,
              orderType: itemOrderType,
              expectedUnitPrice: itemOrderType === "unlimited" ? 0 : Number(item.product.price)
            };
          })
      };
      return runIdempotentRequest(
        async () => (await api.post<{ order: CommittedDiningOrder; replayed: boolean }>(
          "/api/pos/dining/confirm-order",
          body
        )).data,
        async () => (await api.get<{ order: CommittedDiningOrder; replayed: boolean }>(
          `/api/pos/dining/orders/by-idempotency-key/${encodeURIComponent(idempotencyKey)}`
        )).data,
        "dine-in order confirmation"
      );
    },
    onSuccess: async ({ order }, input) => {
      localStorage.setItem(LAST_COMMITTED_ORDER_STORAGE_KEY, order.id);
      setLastCommittedOrderId(order.id);
      queryClient.setQueryData(["pos", "dining", "committed-order", order.id], order);
      const committedRound = input.orderType === "unlimited"
        ? (pendingUnlimitedRoundMetadata?.id === input.unlimitedRoundId
            ? pendingUnlimitedRoundMetadata
            : sessionRounds.find((round) => round.id === input.unlimitedRoundId)
              ?? sessionRounds.filter((round) => round.unlimitedSessionId === activeUnlimitedSession?.id).slice(-1)[0]
              ?? { round_number: 1, pax_count: input.paxCount ?? null })
        : undefined;
      saveOrderSlipPrintMetadata(order.id, {
        roundNumber: committedRound?.round_number,
        guestsAdded: committedRound?.round_number && committedRound.round_number > 1
          ? committedRound.pax_count
          : undefined
      });
      clearCartFor(cartKey);
      rotateDraftKey(cartKey);
      setSelectedDiningSessionId(order.dining_session_id);
      updateBillPrintSnapshot(order.dining_session_id, {
        bill_printed_at: null,
        bill_printed_guest_count: null,
        bill_printed_senior_pwd_count: null
      });
      setPendingUnlimitedRoundId(null);
      setPendingUnlimitedRoundSessionId(null);
      setPendingUnlimitedRoundGuestCount(0);
      setPendingUnlimitedRoundMetadata(null);
      setSelectedReservation(null);
      const returnToExistingTableBoard = customerType === "existing_table"
        && !activeUnlimitedSession
        && !latestCompletedUnlimitedSession;
      if (!returnToExistingTableBoard) {
        setSelectionView("menu");
        setCustomerType("existing_table");
        setCustomerService("dine_in");
      }
      queryClient.invalidateQueries({ queryKey: ["pos", "dining", "tables"] });
      queryClient.invalidateQueries({ queryKey: ["pos", "dining", "sessions"] });
      queryClient.invalidateQueries({ queryKey: ["pos", "dining", "upcoming-reservations"] });
      queryClient.invalidateQueries({ queryKey: ["pos", "kitchen", "orders"] });
      queryClient.invalidateQueries({ queryKey: ["inventory"] });
      queryClient.invalidateQueries({ queryKey: ["products"] });
      const cachedSessions = queryClient.getQueryData<PosDiningSession[]>(["pos", "dining", "sessions"]);
      const cachedSession = cachedSessions?.find((session) => session.id === order.dining_session_id) ?? activeSession;
      const savedOrders = cachedSession?.orders ?? [];
      const savedOrder: PosDiningSession["orders"][number] = {
        id: order.id,
        order_number: order.order_number,
        status: "committed",
        order_type: input.orderType,
        items: order.items.map((item) => ({
          id: item.id,
          name_snapshot: item.name_snapshot,
          quantity: item.quantity,
          unit_price: item.unit_price,
          total_price: item.total_price
        }))
      };
      const updatedOrders = savedOrders.some((item) => item.id === order.id)
        ? savedOrders
        : [...savedOrders, savedOrder];
      const tableTotal = updatedOrders
        .filter((savedOrder) => savedOrder.status === "committed")
        .reduce((sum, savedOrder) => sum + sumOrderLines(savedOrder.items), 0);
      if (cachedSessions) {
        queryClient.setQueryData<PosDiningSession[]>(
          ["pos", "dining", "sessions"],
          cachedSessions.map((session) => session.id === order.dining_session_id
            ? { ...session, orders: updatedOrders }
            : session)
        );
      }
      setOrderPrintWarning("");
      try {
        const printStarted = printDiningOrderSlip(order, false, {
          cashierName: currentCashierName(),
          orderType: input.orderType === "unlimited" ? "UNLIMITED" : "A LA CARTE",
          tableTotal,
          paperSize: systemSettings.receipt_paper_size,
          onError: (error) => {
            console.error("Dine-in order printing failed", error);
            toast(`Order ${shortRef(order.order_number)} was saved, but printing failed. Please retry the print.`, "error");
          },
          onUnassignedStation: (itemCount) => toast(
            `${itemCount} item${itemCount === 1 ? "" : "s"} ${itemCount === 1 ? "has" : "have"} no kitchen station. Set the station in Menu products.`,
            "warning"
          ),
          onAfterPrint: (slipCount) => toast(
            slipCount === 1 ? "Order slip printed" : `${slipCount} order slips printed`
          )
        });
        if (!printStarted) toast("This order is already being printed.", "error");
      } catch (error) {
        console.error("Dine-in order printing failed", error);
        toast(`Order ${shortRef(order.order_number)} was saved, but printing failed. Please retry the print.`, "error");
      }
      if (returnToExistingTableBoard) beginExistingTable();
    },
    onError: (error) => {
      toast(getApiErrorMessage(error, "Unable to confirm this dine-in order."), "error");
    }
  });

  function handleCheckout() {
    if (takeoutItems.length === 0) {
      toast("Add at least one item before checkout.");
      return;
    }

    if (pendingTakeoutOrder?.slipsPrinted) {
      setPaymentOpen(true);
      return;
    }

    if (takeoutPrintInFlight.current) return;
    const pending: PendingTakeoutCheckout = {
      transactionNumber: pendingTakeoutOrder?.transactionNumber ?? createTakeoutTransactionNumber(),
      customerName,
      createdAt: pendingTakeoutOrder?.createdAt ?? new Date().toISOString(),
      items: takeoutItems,
      slipsPrinted: false
    };

    try {
      savePendingTakeoutCheckout(pending);
    } catch (error) {
      console.error("Unable to save the takeout checkout before printing", error);
      toast("The takeout checkout could not be saved, so the order slip was not printed.", "error");
      return;
    }

    takeoutPrintInFlight.current = true;
    setTakeoutPrintPending(true);
    let printErrorOccurred = false;
    try {
      const printStarted = printDiningOrderSlip(pendingTakeoutOrderSlip(pending), false, {
        cashierName: currentCashierName(),
        orderType: "TAKEOUT",
        customerName: pending.customerName,
        paperSize: systemSettings.receipt_paper_size,
        onError: (error) => {
          printErrorOccurred = true;
          console.error("Takeout order slip printing failed", error);
          takeoutPrintInFlight.current = false;
          setTakeoutPrintPending(false);
          toast("The takeout order slip could not be printed. Checkout has not started.", "error");
        },
        onUnassignedStation: (itemCount) => toast(
          `${itemCount} item${itemCount === 1 ? "" : "s"} ${itemCount === 1 ? "has" : "have"} no kitchen station. Set the station in Menu products.`,
          "warning"
        ),
        onAfterPrint: (slipCount) => {
          const printedOrder = { ...pending, slipsPrinted: true };
          try {
            savePendingTakeoutCheckout(printedOrder);
          } catch (error) {
            console.error("Unable to persist the printed takeout checkout", error);
            setPendingTakeoutOrder(printedOrder);
            toast("The slips printed, but the checkout could not be saved for a page refresh.", "error");
          }
          takeoutPrintInFlight.current = false;
          setTakeoutPrintPending(false);
          toast(slipCount === 1 ? "Order slip printed" : `${slipCount} order slips printed`);
          setPaymentOpen(true);
        }
      });
      if (!printStarted && !printErrorOccurred) {
        takeoutPrintInFlight.current = false;
        setTakeoutPrintPending(false);
        toast("This takeout order is already being printed.", "error");
      }
    } catch (error) {
      takeoutPrintInFlight.current = false;
      setTakeoutPrintPending(false);
      console.error("Takeout order slip printing failed", error);
      toast("The takeout order slip could not be printed. Checkout has not started.", "error");
    }
  }

  function handlePrintTestSlip() {
    const ruler = "12345678901234567890123456789012";
    const edgeLine = `|${"-".repeat(30)}|`;
    try {
      printPlainLines("Printer test slip", [
        "PRINTER TEST SLIP",
        "Paper width: " + systemSettings.receipt_paper_size,
        "Printable area: 48 mm",
        ruler,
        edgeLine,
        edgeLine,
        "",
        "ORDER SLIP - NOT A RECEIPT",
        "Table: 4",
        "Order: DEMO-ORDER-001",
        `Date: ${formatDateTime(new Date("2026-11-25T13:00:00+08:00"))}`,
        "Cashier: Demo Cashier",
        "1 x Sample Roll",
        "Amount: PHP 250.00",
        "This order total: PHP 250.00",
        "Table total so far: PHP 500.00",
        "",
        "BILL SLIP - NOT A RECEIPT",
        "Table: 4",
        "A LA CARTE ITEMS",
        "1 x Sample Roll",
        "A la carte subtotal: PHP 250.00",
        "UNLIMITED PACKAGES",
        "2 heads x PHP 500.00",
        "Unlimited subtotal: PHP 1,000.00",
        "ADD-ONS: PHP 100.00",
        "LEFTOVER FEES: PHP 50.00",
        "Senior/PWD: -PHP 50.00",
        "TOTAL TO PAY: PHP 1,350.00",
        "",
        "SAMPLE SUSHI",
        "RECEIPT",
        "PAID",
        "Receipt no: DEMO-RECEIPT-001",
        `Date: ${formatDateTime(new Date("2026-11-25T13:00:00+08:00"))}`,
        "1 x Sample Roll: PHP 250.00",
        "TOTAL PAID: PHP 250.00",
        "Payment: CASH",
        "Amount received: PHP 300.00",
        "Change: PHP 50.00",
        "Thank you!"
      ], systemSettings.receipt_paper_size, undefined, (error) => {
        console.error("Printer test slip failed", error);
        toast("The printer test slip could not be prepared.");
      });
    } catch (error) {
      console.error("Printer test slip failed", error);
      toast("The printer test slip could not be prepared.");
    }
  }

  function handlePrintBillSlip(reprint = false) {
    const preview = billOutPreviewQuery.data;
    if (
      !activeSession
      || !preview
      || billOutPreviewQuery.isFetching
      || billOutMutation.isPending
      || billPrintedMutation.isPending
      || billPrintPending
    ) return;

    try {
      setBillPrintPending(true);
      const started = printBillSlip(preview, systemSettings.receipt_paper_size, () => {
        if (reprint) {
          setBillPrintPending(false);
          toast("Bill printed");
          return;
        }
        billPrintedMutation.mutate({
          sessionId: activeSession.id,
          guestCount: Number(billOutGuestCount),
          seniorPwdCount: Number(billOutSeniorPwdCount),
          billTotal: preview.total
        });
      }, (error) => {
        setBillPrintPending(false);
        console.error("Bill slip printing failed", error);
        toast("The bill slip could not be printed. Checkout has not started.", "error");
      });
      if (!started) {
        setBillPrintPending(false);
        toast("This bill is already being printed.", "error");
      }
    } catch (error) {
      setBillPrintPending(false);
      console.error("Bill slip printing failed", error);
      toast("The bill slip could not be printed. Checkout has not started.", "error");
    }
  }

  function openBillOutDialog(snapshot?: BillPrintSnapshot) {
    if (!activeSession && !snapshot) return;
    setBillOutGuestCount(String(snapshot?.guestCount ?? defaultBillOutGuestCount));
    setBillOutStep(snapshot ? "payment" : "bill");
    setBillOutSeniorPwdCount(String(snapshot?.seniorPwdCount ?? 0));
    setBillOutCashReceived("");
    setBillOutApplyDiscount((snapshot?.seniorPwdCount ?? 0) > 0);
    setTableSessionOpen(false);
    setReturnToTableBoardAfterSessionClose(false);
    setBillOutOpen(true);
  }

  function closeTableSessionDialog() {
    setTableSessionOpen(false);
    if (returnToTableBoardAfterSessionClose) {
      setSelectionView("table-board");
      setReturnToTableBoardAfterSessionClose(false);
    }
  }

  function handleAddRound() {
    if (!activeSession) {
      toast("Select an active table before adding a round.");
      return;
    }
    addUnlimitedRoundMutation.mutate({
      diningSessionId: activeSession.id,
      unlimitedSessionId: activeUnlimitedSession?.id ?? null,
      basePaxCount: activeUnlimitedSession?.pax_count ?? headcount,
      additionalGuests: 0
    });
  }

  function changePendingUnlimitedRoundGuestCount(nextGuestCount: number) {
    if (!pendingUnlimitedRoundSessionId || !pendingUnlimitedRoundId) return;
    const previousGuestCount = pendingUnlimitedRoundGuestCount;
    setPendingUnlimitedRoundGuestCount(nextGuestCount);
    updateUnlimitedRoundGuestsMutation.mutate({
      unlimitedSessionId: pendingUnlimitedRoundSessionId,
      roundId: pendingUnlimitedRoundId,
      additionalGuests: nextGuestCount
    }, {
      onError: () => setPendingUnlimitedRoundGuestCount(previousGuestCount)
    });
  }

  function updateBillPrintSnapshot(sessionId: string, fields: BillPrintFields) {
    queryClient.setQueryData<PosDiningSession[]>(["pos", "dining", "sessions"], (sessions) =>
      sessions?.map((session) => session.id === sessionId ? { ...session, ...fields } : session)
    );
    queryClient.setQueryData<PosTableBillSnapshot[]>(["pos", "dining", "tables"], (tables) =>
      tables?.map((table) => table.active_session?.id === sessionId
        ? { ...table, active_session: { ...table.active_session, ...fields } }
        : table)
    );
  }

  function handleBillOutConfirm() {
    const preview = billOutPreviewQuery.data;
    if (!activeSession || !preview || billOutStep !== "payment" || billOutMutation.isPending) return;

    billOutMutation.mutate({ billSlipTotal: preview.total });
  }

  function scrollBillOutPaymentIntoView() {
    window.setTimeout(() => {
      const input = billOutCashInputRef.current;
      input?.scrollIntoView({ block: "nearest" });
      input?.closest('[role="dialog"]')
        ?.querySelector<HTMLElement>(".pos-primary-action")
        ?.scrollIntoView({ block: "nearest" });
    }, 300);
  }

  function handlePickupCheckout() {
    if (!selectedPickupOrder) return;
    if (selectedPickupOrder.payment_status === "paid") {
      pickupCompletionMutation.mutate({ payment: {}, shouldPrint: true });
      return;
    }
    setPaymentOpen(true);
  }

  async function handleReprintLastOrder() {
    const order = lastCommittedOrderQuery.data;
    if (!order) {
      toast("The saved order is not available to reprint.");
      return;
    }
    let tableTotal: number | null = null;
    try {
      const response = await api.get<{ sessions: PosDiningSession[] }>("/api/pos/dining/sessions");
      const session = response.data.sessions.find((item) => item.id === order.dining_session_id);
      if (session) {
        tableTotal = session.orders
          .filter((savedOrder) => savedOrder.status === "committed")
          .reduce((sum, savedOrder) => sum + sumOrderLines(savedOrder.items), 0);
      }
      queryClient.setQueryData(["pos", "dining", "sessions"], response.data.sessions);
      setOrderPrintWarning("");
    } catch (error) {
      console.error("Unable to load saved table orders for reprint", error);
      setOrderPrintWarning("Reprint is available, but the active table total could not be loaded from saved session lines.");
    }

    try {
      const started = printDiningOrderSlip(order, true, {
        cashierName: currentCashierName(),
        tableTotal,
        paperSize: systemSettings.receipt_paper_size,
        onUnassignedStation: (itemCount) => toast(
          `${itemCount} item${itemCount === 1 ? "" : "s"} ${itemCount === 1 ? "has" : "have"} no kitchen station. Set the station in Menu products.`,
          "warning"
        ),
        onError: (error) => {
          console.error("Dine-in order reprinting failed", error);
          toast("The order is saved, but printing failed.");
        }
      });
      if (!started) toast("This order is already being printed.");
    } catch (error) {
      console.error("Dine-in order reprinting failed", error);
      toast("The order is saved, but the receipt could not be prepared for printing.");
    }
  }

  function beginDineInWalkIn() {
    chooseCustomerService("dine_in");
    chooseCustomerEntry("walk_in", "dine_in");
    setCurrentOrderPath(["Dine-in", "Walk-in"]);
  }

  function beginTakeoutWalkIn() {
    chooseCustomerService("takeout");
    chooseCustomerEntry("walk_in", "takeout");
    setCurrentOrderPath(["Take-out", "Walk-in"]);
  }

  function beginReservationSelection() {
    setNewCustomerFlowMode("reservation");
    setNewCustomerFlowOpen(true);
  }

  function beginPickupSelection() {
    setNewCustomerFlowMode("pickup");
    setNewCustomerFlowOpen(true);
  }

  function chooseCustomerService(nextService: "dine_in" | "takeout") {
    setCustomerService(nextService);
  }

  function chooseCustomerEntry(entry: "walk_in" | "reservation" | "pickup", service = customerService) {
    setSelectedDiningSessionId("");
    setPendingUnlimitedRoundId(null);
    setPendingUnlimitedRoundSessionId(null);
    setPendingUnlimitedRoundGuestCount(0);
    setPendingUnlimitedRoundMetadata(null);
    setTableSessionOpen(false);
    if (service === "dine_in") {
      setCustomerType("new_customer");
      if (entry === "reservation") {
        setDineInEntryType("reservation");
        setTableBoardPurpose("reservation");
        setSelectedTable(null);
        setSelectedReservation(null);
      } else {
        setDineInEntryType("walk_in");
        setTableBoardPurpose("walk_in");
        setSelectedTable(null);
        setSelectedReservation(null);
      }
      setSelectionView("menu");
      return;
    }

    setCustomerType(entry === "pickup" ? "pickup_customer" : "new_customer");
    setSelectedPickupOrder(null);
    setSelectionView("menu");
  }

  function startNewCustomerOrdering(selection: NewCustomerSelection) {
    chooseCustomerService(selection.service);
    chooseCustomerEntry(selection.entry, selection.service);
    setCurrentOrderPath(selection.path);
    if (selection.reservation) {
      selectReservation(selection.reservation);
    }
    if (selection.pickupOrder) {
      selectPickupOrder(selection.pickupOrder);
    }
  }

  function clearCurrentOrderPath(force = false) {
    if (pendingTakeoutOrder?.slipsPrinted && !force) {
      toast("The takeout slips are already printed. Complete checkout before clearing this order.", "error");
      return;
    }
    if (pendingTakeoutOrder) {
      try {
        savePendingTakeoutCheckout(null);
      } catch (error) {
        console.error("Unable to clear the saved takeout checkout", error);
        toast("The saved takeout checkout could not be cleared.", "error");
        if (!force) return;
        setPendingTakeoutOrder(null);
      }
    }
    setCustomerType("new_customer");
    setCustomerService("takeout");
    setDineInEntryType("walk_in");
    setSelectionView("menu");
    setTableBoardPurpose("walk_in");
    setSelectedDiningSessionId("");
    setSelectedTable(null);
    setSelectedReservation(null);
    setReservationTableSelection([]);
    setSelectedPickupOrder(null);
    setCurrentOrderPath([]);
    setCustomerName("");
    setDineOrderType("ala_carte");
    setDineHeadcount(1);
    clearCartFor("takeout");
    clearCartFor("dine_in_ala_carte");
    clearCartFor("dine_in_unlimited");
    selectCart("takeout");
  }

  function beginExistingTable() {
    setCurrentOrderPath([]);
    setCustomerType("existing_table");
    setCustomerService("dine_in");
    setTableBoardPurpose("existing_table");
    setSelectedTable(null);
    setSelectedReservation(null);
    setSelectedPickupOrder(null);
    setSelectedDiningSessionId("");
    setPendingUnlimitedRoundId(null);
    setPendingUnlimitedRoundSessionId(null);
    setPendingUnlimitedRoundGuestCount(0);
    setPendingUnlimitedRoundMetadata(null);
    setTableSessionOpen(false);
    setReturnToTableBoardAfterSessionClose(false);
    setSelectionView("table-board");
  }

  function selectTable(selection: {
    tableId: string;
    tableNumber: number;
    sessionId: string | null;
    hasUnlimitedSession: boolean;
    billPrintedAt: string | null;
    billPrintedGuestCount: number | null;
    billPrintedSeniorPwdCount: number | null;
  }) {
    if (selection.sessionId !== selectedDiningSessionId) {
      setPendingUnlimitedRoundId(null);
      setPendingUnlimitedRoundSessionId(null);
      setPendingUnlimitedRoundGuestCount(0);
      setPendingUnlimitedRoundMetadata(null);
    }
    setSelectedTable({
      id: selection.tableId,
      number: selection.tableNumber,
      tableIds: [selection.tableId],
      tableNumbers: [selection.tableNumber]
    });
    setSelectedDiningSessionId(selection.sessionId ?? "");
    setSelectedReservation(null);
    if (tableBoardPurpose === "walk_in" && !selection.sessionId) {
      toast(`Table ${selection.tableNumber} selected for dine in`);
    }
    const hasDraftItems = carts.dine_in_ala_carte.length > 0 || carts.dine_in_unlimited.length > 0;
    const savedBill = Boolean(
      selection.sessionId
      && selection.billPrintedAt
      && selection.billPrintedGuestCount !== null
      && selection.billPrintedGuestCount !== undefined
      && selection.billPrintedSeniorPwdCount !== null
      && selection.billPrintedSeniorPwdCount !== undefined
      && !hasDraftItems
    );
    const savedBillSnapshot = selection.billPrintedGuestCount !== null
      && selection.billPrintedGuestCount !== undefined
      && selection.billPrintedSeniorPwdCount !== null
      && selection.billPrintedSeniorPwdCount !== undefined
      ? {
          guestCount: selection.billPrintedGuestCount,
          seniorPwdCount: selection.billPrintedSeniorPwdCount
        }
      : undefined;
    const openUnlimitedSession = tableBoardPurpose === "existing_table"
      && Boolean(selection.sessionId)
      && selection.hasUnlimitedSession;
    setTableSessionOpen(openUnlimitedSession && !savedBill);
    setReturnToTableBoardAfterSessionClose(openUnlimitedSession && !savedBill);
    setSelectionView("menu");
    if (savedBill && savedBillSnapshot) openBillOutDialog(savedBillSnapshot);
  }

  function selectReservation(reservation: { id: string; customer_name: string; time: string; party_size: number; table_numbers: number[] }) {
    setSelectedReservation({
      id: reservation.id,
      name: reservation.customer_name,
      time: reservation.time,
      partySize: reservation.party_size,
      tableNumbers: reservation.table_numbers
    });
    setTableBoardPurpose("reservation");
    setSelectedTable(null);
    setReservationTableSelection([]);
    setSelectedDiningSessionId("");
    setSelectionView("table-board");
  }

  function selectReservationTables(selection: Array<{ tableId: string; tableNumber: number; capacity: number }>) {
    if (selection.length === 0) return;
    setSelectedTable({
      id: selection[0].tableId,
      number: selection[0].tableNumber,
      tableIds: selection.map(({ tableId }) => tableId),
      tableNumbers: selection.map(({ tableNumber }) => tableNumber)
    });
    setSelectedDiningSessionId("");
    setReservationTableSelection(selection);
    setSelectionView("menu");
  }

  function selectPickupOrder(order: PickupOrder) {
    setSelectedPickupOrder(order);
    setSelectionView("menu");
  }

  function selectDineOrderType(nextType: "ala_carte" | "unlimited") {
    setDineOrderType(nextType);
    selectCart("dine_in_ala_carte");
  }

  function addOrderBuilderItem(product: PosProduct, diningOrderType?: "ala_carte" | "unlimited") {
    if (diningOrderType) addItemTo(cartKey, product, 1, diningOrderType);
    else addItem(product);
  }

  function handlePrimaryAction() {
    if (isPickupCustomer) {
      if (selectedPickupOrder) handlePickupCheckout();
      return;
    }
    if (isDineIn) {
      if (!selectedTable) {
        if (selectedReservation) {
          if (reservationTablesReady) {
            selectReservationTables(reservationTableSelection);
          }
          return;
        }
        setSelectionView(selectedReservation
          ? "table-board"
          : dineInEntryType === "reservation" ? "reservation-list" : "table-board");
      } else {
        if (items.length === 0) {
          if (
            customerType === "existing_table"
            && selectedDiningSessionId
            && hasCommittedTableOrders
            && !activeUnlimitedSession
          ) {
            openBillOutDialog();
          }
          return;
        }
        if (dineInConfirmationMutation.isPending) return;
        const selection = selectedReservation
          ? {
              type: "reservation" as const,
              reservationId: selectedReservation.id,
              tableIds: selectedTable?.tableIds ?? []
            }
          : selectedDiningSessionId
            ? { type: "session" as const, sessionId: selectedDiningSessionId }
            : { type: "table" as const, tableId: selectedTable!.id };
        dineInConfirmationMutation.mutate({
          selection,
          orderType: hasUnlimitedItems ? "unlimited" : "ala_carte",
          unlimitedRoundId: hasUnlimitedItems ? pendingUnlimitedRoundId : null,
          ...(hasUnlimitedItems ? { paxCount: headcount } : {})
        });
      }
      return;
    }
    handleCheckout();
  }

  const actionLabel = isPickupCustomer
    ? "Checkout"
    : customerType === "existing_table"
      ? items.length === 0 ? "Print bill" : "Confirm and print"
      : isDineIn
        ? selectedTable ? "Confirm & Print" : selectedReservation ? "Select table/s" : "Proceed"
        : pendingTakeoutOrder?.slipsPrinted ? "Checkout" : "Confirm and print";
  const actionDisabled = isPickupCustomer
    ? !selectedPickupOrder || pickupCompletionMutation.isPending
    : isDineIn
      ? Boolean(selectedReservation) && !selectedTable
        ? !reservationTablesReady
        : customerType === "existing_table" && items.length === 0
          ? !selectedDiningSessionId
            || !hasCommittedTableOrders
            || Boolean(activeUnlimitedSession)
            || billOutMutation.isPending
          : (Boolean(selectedTable) && items.length === 0)
            || dineInConfirmationMutation.isPending
            || (hasUnlimitedItems && (
            !Number.isInteger(headcount)
            || headcount < 1
            || headcount > 100
            || unlimitedSettingsQuery.isError
            || !unlimitedSettingsQuery.data
            ))
      : takeoutItems.length === 0 || checkoutMutation.isPending || takeoutPrintPending;
  const takeoutCartLocked = Boolean(
    pendingTakeoutOrder?.slipsPrinted
    && customerType === "new_customer"
    && customerService === "takeout"
  );

  const selectionContent = selectionView === "table-board" ? (
    <DiningService
      key={`table-board-${tableBoardPurpose}-${selectedReservation?.id ?? ""}`}
      mode="board"
      boardPurpose={tableBoardPurpose}
      selectedReservationId={selectedReservation?.id ?? null}
      reservationPartySize={selectedReservation?.partySize ?? 0}
      embedded
      onBackToBoard={() => {
        if (tableBoardPurpose === "reservation") {
          setSelectedReservation(null);
          setSelectedTable(null);
          setReservationTableSelection([]);
          setSelectionView("reservation-list");
          return;
        }
        if (tableBoardPurpose === "existing_table") {
          setCustomerType("new_customer");
          setCustomerService("takeout");
          setSelectionView("menu");
          return;
        }
        setSelectionView("menu");
      }}
      onTableSelected={selectTable}
      onReservationTableSelectionChange={setReservationTableSelection}
      boardActionLabel={tableBoardPurpose === "reservation" ? actionLabel : undefined}
      boardActionDisabled={actionDisabled}
      onBoardAction={tableBoardPurpose === "reservation" ? handlePrimaryAction : undefined}
    />
  ) : selectionView === "reservation-list" ? (
    <DiningService
      key="reservation-picker"
      mode="reservation-picker"
      embedded
      onBackToBoard={() => setSelectionView("menu")}
      onReservationSelected={selectReservation}
    />
  ) : null;

  if (!allowed) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-4 px-6 text-center">
        <h1 className="text-2xl font-semibold text-slate-950">POS access required</h1>
        <p className="max-w-md text-slate-600">Sign in with an admin or cashier account to use the POS.</p>
        <Link className="text-red-700 underline" to="/staff/login">
          Sign in
        </Link>
      </main>
    );
  }

  return (
    <main className="pos-page min-h-screen bg-slate-100 px-4 py-4 lg:pr-6">
      <div className="pos-page-content grid w-full gap-4">
        {orderPrintWarning && <p role="alert" className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">{orderPrintWarning}</p>}
        {billOutMismatchWarning && <p role="alert" className="rounded-md border border-red-300 bg-red-50 p-3 text-sm font-semibold text-red-900">{billOutMismatchWarning}</p>}
        {lastPickupReceipt && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3">
            <p className="text-sm font-medium text-emerald-900">
              Pickup order {shortRef(lastPickupReceipt.transaction_number)} completed.
            </p>
            <Button
              type="button"
              variant="outline"
              onClick={() => printReceipt(lastPickupReceipt, systemSettings, (error) => {
                console.error("Pickup receipt reprinting failed", error);
                toast("The pickup receipt could not be prepared for printing.");
              })}
            >
              <Printer className="mr-2 h-4 w-4" /> Print Receipt
            </Button>
          </div>
        )}

        <PosOrderBuilder
          customerType={customerType}
          customerPath={customerPath}
          orderStage={orderStage}
          onDineInWalkIn={beginDineInWalkIn}
          onReservation={beginReservationSelection}
          onTakeoutWalkIn={beginTakeoutWalkIn}
          onPickup={beginPickupSelection}
          onExistingTable={beginExistingTable}
          workspaceHeader={<PosHeader onPrintTestSlip={handlePrintTestSlip} />}
          selectionContent={selectionContent}
          actionInSelectionView={selectionView === "table-board"}
          cartSelectionStatus={selectedReservation && !selectedTable ? (
            <div className="rounded-md border border-slate-200 bg-slate-50 p-3 text-sm">
              <p className="font-semibold text-slate-900">{selectedReservation.name}</p>
              <p className="text-slate-600">
                Selected seats: {selectedReservationSeats} / {selectedReservation.partySize}
              </p>
              {reservationTableSelection.length > 0 && (
                <p className="text-slate-600">
                  Selected table{reservationTableSelection.length === 1 ? "" : "s"}: {reservationTableSelection.map(({ tableNumber }) => tableNumber).join(", ")}
                </p>
              )}
            </div>
          ) : takeoutRestoreError ? (
            <p role="alert" className="rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-900">{takeoutRestoreError}</p>
          ) : pendingTakeoutOrder?.slipsPrinted ? (
            <p role="status" className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
              Slips already printed for {pendingTakeoutOrder.transactionNumber}. Items are locked; choose Checkout to resume payment.
            </p>
          ) : null}
          selectionSummary={selectedTable
            ? selectedReservation
              ? `${selectedReservation.name} · ${selectedReservation.time} · Table${selectedTable.tableNumbers.length === 1 ? "" : "s"} ${selectedTable.tableNumbers.join(", ")} selected`
              : `Table ${activeSession?.table.table_number ?? selectedTable.number} selected`
            : selectedReservation
              ? `${selectedReservation.name} · ${selectedReservation.time} · ${selectedReservation.partySize} guests · choose table(s)`
              : null}
          onOpenTableSession={
            customerType === "existing_table"
            && (activeUnlimitedSession || latestCompletedUnlimitedSession || orderType === "unlimited")
              ? () => setTableSessionOpen(true)
              : undefined
          }
          currentOrderPath={currentOrderPath}
          onClearCurrentOrder={clearCurrentOrderPath}
          takeoutLocked={takeoutCartLocked}
          customerService={customerService}
          cartKey={cartKey}
          orderType={orderType}
          onOrderTypeChange={selectDineOrderType}
          headcount={headcount}
          onHeadcountChange={setDineHeadcount}
          products={productsQuery.data ?? []}
          productsLoading={productsQuery.isLoading}
          productsError={productsQuery.isError}
          items={isPickupCustomer ? [] : items}
          existingTableOrders={customerType === "existing_table" ? existingTableOrders : []}
          pickupOrder={selectedPickupOrder}
          unlimitedPricePerPerson={unlimitedSettingsQuery.data?.price_per_person ?? null}
          activeUnlimitedPaxCount={activeUnlimitedSession?.pax_count ?? null}
          activeUnlimitedPricePerPerson={activeUnlimitedSession?.price_per_pax ?? null}
          pendingUnlimitedRoundId={pendingUnlimitedRoundId}
          pendingUnlimitedRoundGuestCount={pendingUnlimitedRoundGuestCount}
          pendingUnlimitedRoundGuestUpdatePending={updateUnlimitedRoundGuestsMutation.isPending}
          onPendingUnlimitedRoundGuestCountChange={changePendingUnlimitedRoundGuestCount}
          unlimitedMenuScope={unlimitedMenuScope}
          onAddItem={(product, itemOrderType) => {
            if (!isPickupCustomer && !takeoutCartLocked) addOrderBuilderItem(product, itemOrderType);
          }}
          onRemoveItem={(productId, itemOrderType) => {
            if (!takeoutCartLocked) removeItemFrom(cartKey, productId, itemOrderType);
          }}
          onDecrementItem={(productId, itemOrderType) => {
            if (!takeoutCartLocked) decrementItemFrom(cartKey, productId, itemOrderType);
          }}
          customerName={customerName}
          onCustomerNameChange={(name) => {
            if (!takeoutCartLocked) setCustomerName(name);
          }}
          lastCommittedOrderNumber={isPickupCustomer ? null : lastCommittedOrderQuery.data?.order_number}
          onReprintLastOrder={handleReprintLastOrder}
          actionLabel={actionLabel}
          actionDisabled={actionDisabled}
          actionPending={pickupCompletionMutation.isPending || dineInConfirmationMutation.isPending || checkoutMutation.isPending || takeoutPrintPending}
          actionSucceeded={pickupCompletionMutation.isSuccess || dineInConfirmationMutation.isSuccess || checkoutMutation.isSuccess}
          onAction={handlePrimaryAction}
        />

      </div>

      <NewCustomerFlowModal
        open={newCustomerFlowOpen}
        initialMode={newCustomerFlowMode}
        onClose={() => setNewCustomerFlowOpen(false)}
        onStartOrdering={startNewCustomerOrdering}
      />
      <Dialog
        open={tableSessionOpen}
        title={`Table ${activeSession?.table.table_number ?? selectedTable?.number ?? ""} session`}
        onClose={() => {
          closeTableSessionDialog();
        }}
        panelClassName="max-w-5xl"
      >
        {!activeSession ? (
          <p role="status" className="text-sm text-slate-600">Loading the active table session...</p>
        ) : (
          <div
            data-testid="table-session-layout"
            className="table-session-layout grid gap-5 md:grid-cols-[minmax(16rem,0.85fr)_minmax(0,1.15fr)]"
          >
            <section aria-label="Actions" className="grid content-start gap-4">
              <h3 className="text-sm font-bold uppercase tracking-wide text-slate-700">Actions</h3>
            {activeUnlimitedSession?.first_round_at ? (
              <>
                <UnlimitedTimer
                  firstRoundAt={activeUnlimitedSession.first_round_at}
                  endsAt={activeUnlimitedSession.ends_at}
                />
                <div className="grid gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={
                      extendUnlimitedSessionMutation.isPending
                      || unlimitedSettingsQuery.isLoading
                      || unlimitedSettingsQuery.isError
                      || !unlimitedSettingsQuery.data?.extension_minutes
                    }
                    onClick={() => extendUnlimitedSessionMutation.mutate(activeUnlimitedSession.id)}
                  >
                    {extendUnlimitedSessionMutation.isPending
                      ? "Extending..."
                      : `Extend (${unlimitedSettingsQuery.data?.extension_minutes ?? 30} min, no fee)`}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={addUnlimitedRoundMutation.isPending}
                    onClick={handleAddRound}
                  >
                    {addUnlimitedRoundMutation.isPending ? "Adding round..." : "Add round"}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={
                      endUnlimitedSessionMutation.isPending
                      || carts.dine_in_ala_carte.length > 0
                      || carts.dine_in_unlimited.length > 0
                    }
                    onClick={() => endUnlimitedSessionMutation.mutate(activeUnlimitedSession.id)}
                  >
                    {endUnlimitedSessionMutation.isPending ? "Ending session..." : "End session"}
                  </Button>
                </div>
              </>
            ) : activeUnlimitedSession ? (
              <>
                <p className="text-sm text-slate-600">The timer has not started.</p>
                <div className="grid gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={
                      startUnlimitedSessionMutation.isPending
                      || unlimitedSettingsQuery.isLoading
                      || unlimitedSettingsQuery.isError
                      || !unlimitedSettingsQuery.data
                    }
                    onClick={() => startUnlimitedSessionMutation.mutate({
                      sessionId: activeSession.id,
                      paxCount: activeUnlimitedSession.pax_count
                    })}
                  >
                    {startUnlimitedSessionMutation.isPending ? "Starting timer..." : "Start timer"}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={addUnlimitedRoundMutation.isPending}
                    onClick={handleAddRound}
                  >
                    {addUnlimitedRoundMutation.isPending ? "Adding round..." : "Add round"}
                  </Button>
                </div>
              </>
            ) : latestCompletedUnlimitedSession ? (
              <>
                <p className="text-sm text-slate-600">The Unlimited session has ended.</p>
                <Button
                  type="button"
                  disabled={
                    billOutMutation.isPending
                    || carts.dine_in_ala_carte.length > 0
                    || carts.dine_in_unlimited.length > 0
                  }
                  onClick={() => openBillOutDialog()}
                >
                  Print Bill
                </Button>
              </>
            ) : (
              <>
                <p className="text-sm text-slate-600">Start the timer to begin an Unlimited session.</p>
                <Button
                  type="button"
                  variant="outline"
                  disabled={
                    startUnlimitedSessionMutation.isPending
                    || unlimitedSettingsQuery.isLoading
                    || unlimitedSettingsQuery.isError
                    || !unlimitedSettingsQuery.data
                    || !Number.isInteger(headcount)
                    || headcount < 1
                    || headcount > 100
                  }
                  onClick={() => startUnlimitedSessionMutation.mutate({
                    sessionId: activeSession.id,
                    paxCount: headcount
                  })}
                >
                  {startUnlimitedSessionMutation.isPending ? "Starting timer..." : "Start timer"}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={addUnlimitedRoundMutation.isPending}
                  onClick={handleAddRound}
                >
                  {addUnlimitedRoundMutation.isPending ? "Adding round..." : "Add round"}
                </Button>
                {hasCommittedTableOrders && (
                  <Button
                    type="button"
                    disabled={
                      billOutMutation.isPending
                      || carts.dine_in_ala_carte.length > 0
                      || carts.dine_in_unlimited.length > 0
                    }
                    onClick={() => openBillOutDialog()}
                  >
                    Print Bill
                  </Button>
                )}
              </>
            )}
            {(carts.dine_in_ala_carte.length > 0 || carts.dine_in_unlimited.length > 0) && (
              <p className="text-xs text-slate-600">Commit or clear the cart before ending the session or printing the bill.</p>
            )}
            </section>
            <section
              aria-label="Order status"
              tabIndex={0}
              className="max-h-[60vh] min-h-0 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50 p-4"
            >
              <h3 className="text-sm font-bold uppercase tracking-wide text-slate-700">Order status</h3>
              <div className="mt-4 grid gap-3">
                {sessionRounds.length > 0 ? sessionRounds.map((round) => (
                  <section key={`${round.unlimitedSessionId}-${round.id}`} className="rounded-md border border-slate-200 bg-white p-3">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <h4 className="font-semibold text-slate-900">Round {round.round_number}</h4>
                      <p className="text-sm text-slate-600">{round.guestSummary}</p>
                    </div>
                    {round.items.length > 0 ? (
                      <ul className="mt-2 grid gap-1 text-sm text-slate-700">
                        {round.items.map((item) => (
                          <li key={item.id}>{item.quantity} × {item.selling_product.name}</li>
                        ))}
                      </ul>
                    ) : (
                      <p className="mt-2 text-sm text-slate-500">No items yet.</p>
                    )}
                  </section>
                )) : (
                  <p className="text-sm text-slate-500">No Unlimited rounds recorded yet.</p>
                )}
                {aLaCarteSessionItems.length > 0 && (
                  <section className="rounded-md border border-slate-200 bg-white p-3">
                    <h4 className="font-semibold text-slate-900">A la carte items</h4>
                    <ul className="mt-2 grid gap-1 text-sm text-slate-700">
                      {aLaCarteSessionItems.map((item) => (
                        <li key={item.id}>{item.quantity} × {item.name_snapshot}</li>
                      ))}
                    </ul>
                  </section>
                )}
                {sessionRounds.length === 0 && aLaCarteSessionItems.length === 0 && (
                  <p className="text-sm text-slate-500">No ordered items yet.</p>
                )}
              </div>
            </section>
          </div>
        )}
      </Dialog>
      <PaymentModal
        open={paymentOpen}
        pending={isPickupCustomer ? pickupCompletionMutation.isPending : checkoutMutation.isPending}
        total={isPickupCustomer ? selectedPickupOrder?.total ?? 0 : totals.total}
        tableName={activeSession?.table.table_number ? String(activeSession.table.table_number) : null}
        previewRequest={isPickupCustomer && selectedPickupOrder
          ? {
            url: `/api/pos/pickup-orders/${encodeURIComponent(selectedPickupOrder.order_number)}/complete`,
            body: {}
          }
          : {
            url: "/api/pos/transaction",
            body: {
              customerName,
              transactionNumber: pendingTakeoutOrder?.transactionNumber,
              transactionType: "takeout",
              paymentMethod: "cash",
              items: takeoutItems.map((item) => ({
                productId: item.product.id,
                quantity: item.quantity,
                unitPrice: Number(item.product.price)
              }))
            }
          }}
        onClose={() => setPaymentOpen(false)}
        onConfirm={(payment) => {
          if (isPickupCustomer) {
            if (payment.paymentMethod !== "cash") return;
            pickupCompletionMutation.mutate({
              payment: {
                paymentMethod: "cash",
                cashReceived: payment.cashReceived,
                applyDiscount: payment.applyDiscount,
                guestCount: payment.guestCount,
                seniorPwdCount: payment.seniorPwdCount
              },
              shouldPrint: true
            });
          } else {
            checkoutMutation.mutate({
              ...payment,
              transactionNumber: pendingTakeoutOrder?.transactionNumber
            });
          }
        }}
      />
      <Dialog
        open={billOutOpen}
        title={`${billOutStep === "bill" ? "Print Bill" : "Checkout"} Table ${activeSession?.table.table_number ?? ""}`}
        onClose={() => {
          setBillOutOpen(false);
          setBillOutStep("bill");
        }}
        panelClassName="max-w-xl"
      >
        <div className="grid gap-4">
          {billOutStep === "bill" && billOutHasDiscountableItems && (
            <SeniorPwdDiscountFields
              applyDiscount={billOutApplyDiscount}
              guestCount={billOutGuestCount}
              seniorPwdCount={billOutSeniorPwdCount}
              onApply={() => setBillOutApplyDiscount(true)}
              onGuestCountChange={setBillOutGuestCount}
              onSeniorPwdCountChange={setBillOutSeniorPwdCount}
              guestCountLabel="Total guests"
              guestCountAriaLabel="Bill-out guest count"
            />
          )}
          {billOutPreviewQuery.isLoading && <p className="text-sm text-slate-500">Calculating bill...</p>}
          {billOutPreviewQuery.isError && <p role="alert" className="text-sm text-red-700">Unable to calculate the bill. Check the guest counts and retry.</p>}
          {billOutPreviewQuery.data && (
            <div className="grid gap-2 rounded-md bg-slate-50 p-3 text-sm">
              {billOutPreviewQuery.data.unlimited_lines.some((line) => line.quantity > 0) && (
                <section className="grid gap-1">
                  <p className="font-semibold text-slate-800">Unlimited per round</p>
                  {billOutPreviewQuery.data.unlimited_lines.filter((line) => line.quantity > 0).map((line, index) => (
                    <TotalLine
                      key={`${line.name}-${index}`}
                      label={`${line.name} · ${line.quantity} × ${money(line.unit_price)}`}
                      value={line.total_price}
                    />
                  ))}
                </section>
              )}
              {billOutPreviewQuery.data.a_la_carte_lines.length > 0 && (
                <section className="grid gap-1">
                  <p className="font-semibold text-slate-800">A la carte items</p>
                  {billOutPreviewQuery.data.a_la_carte_lines.map((line, index) => (
                    <TotalLine
                      key={`${line.name}-${index}`}
                      label={`${line.quantity} × ${line.name}`}
                      value={line.total_price}
                    />
                  ))}
                </section>
              )}
              {billOutPreviewQuery.data.unlimited_order_lines.length > 0 && (
                <section className="grid gap-1">
                  <p className="font-semibold text-slate-800">Add-ons</p>
                  {billOutPreviewQuery.data.unlimited_order_lines.map((line, index) => (
                    <TotalLine
                      key={`${line.name}-${index}`}
                      label={`${line.quantity} × ${line.name}`}
                      value={line.total_price}
                    />
                  ))}
                </section>
              )}
              {billOutPreviewQuery.data.leftover_lines.map((line, index) => (
                <TotalLine key={`${line.name}-${index}`} label={line.name} value={line.total} />
              ))}
              <TotalLine label="Subtotal" value={billOutPreviewQuery.data.subtotal} />
              {billOutApplyDiscount && (
                <TotalLine
                  label={`Senior/PWD discount (${billOutPreviewQuery.data.discounted_guest_count} guests × ${billOutPreviewQuery.data.discount_rate_snapshot * 100}% of ${money(billOutPreviewQuery.data.discount_base_snapshot)} a-la-carte total)`}
                  value={-billOutPreviewQuery.data.discount_amount}
                />
              )}
              <TotalLine label="Total due" value={billOutPreviewQuery.data.total} strong />
            </div>
          )}
          {billOutStep === "payment" && (
            <>
              <div className="grid gap-2">
                <p className="text-sm font-semibold uppercase text-slate-500">Payment method</p>
                <div aria-label="Bill-out payment method" className="grid grid-cols-3 gap-2" role="group">
                  {([
                    ["cash", "Cash", <Banknote key="cash-icon" className="h-5 w-5" />],
                    ["gcash", "GCash", <Smartphone key="gcash-icon" className="h-5 w-5" />],
                    ["bank_transfer", "BPI", <Landmark key="bpi-icon" className="h-5 w-5" />]
                  ] as const).map(([value, label, icon]) => (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={billOutPaymentMethod === value}
                      className={`flex min-h-16 items-center justify-center gap-2 rounded-md border p-3 text-sm font-semibold transition ${
                        billOutPaymentMethod === value
                          ? "border-red-700 bg-red-50 text-red-800"
                          : "border-slate-300 bg-white text-slate-900 hover:bg-slate-50"
                      }`}
                      onClick={() => setBillOutPaymentMethod(value)}
                    >
                      {icon}
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              {billOutPaymentMethod === "cash" && (
                <label className="grid gap-1 text-sm font-medium text-slate-700">
                  Cash received
                  <input
                    ref={billOutCashInputRef}
                    aria-label="Bill-out cash received"
                    autoFocus
                    className="h-11 rounded-md border border-slate-300 px-3"
                    type="number"
                    inputMode="decimal"
                    enterKeyHint="done"
                    min={billOutPreviewQuery.data?.total ?? 0}
                    step="0.01"
                    value={billOutCashReceived}
                    onChange={(event) => setBillOutCashReceived(event.target.value)}
                    onKeyDown={(event) => blurPosInputOnEnter(event, (enterEvent) => {
                      scrollBillOutPaymentIntoView();
                      if (
                        billOutStep === "payment"
                        && !billOutMutation.isPending
                        && billOutPreviewQuery.data
                        && Number(billOutCashReceived) >= billOutPreviewQuery.data.total
                      ) {
                        enterEvent.preventDefault();
                        handleBillOutConfirm();
                      }
                    })}
                  />
                  <span className="flex flex-wrap gap-2" role="group" aria-label="Quick cash amounts">
                    {([
                      ["Exact", billOutPreviewQuery.data?.total ?? 0],
                      ["PHP 100", 100],
                      ["PHP 500", 500],
                      ["PHP 1,000", 1000]
                    ] as const)
                      .filter((option, index, options) =>
                        options.findIndex((candidate) => candidate[1] === option[1]) === index
                      )
                      .map(([label, amount]) => (
                      <Button
                        key={label}
                        className="min-h-11"
                        type="button"
                        variant="outline"
                        disabled={amount < (billOutPreviewQuery.data?.total ?? Number.POSITIVE_INFINITY)}
                        onClick={() => setBillOutCashReceived(amount.toFixed(2))}
                      >
                        {label}
                      </Button>
                    ))}
                  </span>
                  {billOutPreviewQuery.data && (
                    <span className="text-sm font-semibold text-slate-700">
                      Change: {money(Math.max(
                        Number(billOutCashReceived) - billOutPreviewQuery.data.total,
                        0
                      ))}
                    </span>
                  )}
                </label>
              )}
            </>
          )}
          {billOutStep === "payment" && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-slate-600">The unpaid bill has been printed. Complete payment to print the paid receipt.</p>
              <Button
                type="button"
                variant="outline"
                disabled={!billOutPreviewQuery.data || billOutPreviewQuery.isFetching || billOutMutation.isPending || billPrintPending}
                onClick={() => handlePrintBillSlip(true)}
              >
                Reprint bill
              </Button>
            </div>
          )}
          <Button
            className="pos-primary-action"
            disabled={billOutStep === "bill"
              ? !billOutPreviewQuery.data || billOutPreviewQuery.isFetching || billPrintedMutation.isPending || billPrintPending
              : billOutMutation.isPending
                || !billOutPreviewQuery.data
                || (billOutPaymentMethod === "cash"
                  && Number(billOutCashReceived) < (billOutPreviewQuery.data?.total ?? Number.POSITIVE_INFINITY))}
            onClick={billOutStep === "bill" ? () => handlePrintBillSlip() : handleBillOutConfirm}
          >
            {billOutStep === "bill"
              ? billPrintPending || billPrintedMutation.isPending
                ? <><LoaderCircle className="pos-action-spinner mr-2 inline h-4 w-4" aria-hidden="true" />Printing bill...</>
                : "Print Bill"
              : billOutMutation.isPending
                ? <><LoaderCircle className="pos-action-spinner mr-2 inline h-4 w-4" aria-hidden="true" />Completing payment...</>
                : "Complete Payment"}
          </Button>
        </div>
      </Dialog>
    </main>
  );
}

function TotalLine({ label, value, strong = false }: { label: string; value: number; strong?: boolean }) {
  return (
    <div className={`flex items-center justify-between ${strong ? "text-lg font-semibold text-slate-950" : "text-slate-600"}`}>
      <span>{label}</span>
      <span>{money(value)}</span>
    </div>
  );
}

function printBillSlip(
  preview: DiningCheckoutPreview,
  paperSize: string,
  afterPrint: () => void,
  onError: (error: unknown) => void
) {
  return printReceiptDocument({
    key: `bill:${preview.session_id}`,
    title: `Bill slip, table ${preview.table_number}`,
    content: renderBillSlip(preview, { profile: getPrintProfile(paperSize) }),
    paperSize,
    onAfterPrint: afterPrint,
    onError
  });
}

function printReceipt(
  transaction: PosTransaction,
  settings: SystemSettings,
  onError: (error: unknown) => void
) {
  try {
    const profile = getPrintProfile(settings.receipt_paper_size);
    return printReceiptDocument({
      key: `paid:${transaction.transaction_number}`,
      title: `Receipt ${transaction.transaction_number}`,
      content: renderPaidReceipt(transaction, { footer: settings.receipt_footer, profile }),
      paperSize: settings.receipt_paper_size,
      onError
    });
  } catch (error) {
    onError(error);
    return false;
  }
}
