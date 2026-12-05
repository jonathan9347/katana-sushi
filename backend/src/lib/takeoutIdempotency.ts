export type ExpectedTakeoutTransaction = {
  transactionType: string;
  customerName: string | null;
  paymentMethod: string;
  subtotal: number;
  tax: number;
  discountAmount: number;
  discountBase: number;
  discountRate: number;
  guestCount: number;
  discountGuestCount: number;
  total: number;
  cashReceived: number | null;
  changeDue: number | null;
  items: Array<{ productId: string; quantity: number; unitPrice: number }>;
};

type ExistingTakeoutTransaction = {
  transaction_type: string;
  customer_name: string | null;
  payment_method: string;
  subtotal: number | string;
  tax: number | string;
  discount_amount: number | string;
  discount_base_snapshot: number | string | null;
  discount_rate_snapshot: number | string | null;
  guest_count: number | null;
  discount_guest_count: number | null;
  total: number | string;
  cash_received: number | string | null;
  change_due: number | string | null;
  items: Array<{
    selling_product_id: string;
    quantity: number;
    unit_price: number | string;
  }>;
};

function normalizedItems(items: ExpectedTakeoutTransaction["items"]) {
  return items.map((item) => ({
    productId: item.productId,
    quantity: item.quantity,
    unitPrice: Number(item.unitPrice).toString()
  })).sort((left, right) =>
    left.productId.localeCompare(right.productId)
    || left.quantity - right.quantity
    || left.unitPrice.localeCompare(right.unitPrice)
  );
}

export function matchesTakeoutTransaction(
  existing: ExistingTakeoutTransaction,
  expected: ExpectedTakeoutTransaction
) {
  const existingItems = existing.items.map((item) => ({
    productId: item.selling_product_id,
    quantity: item.quantity,
    unitPrice: Number(item.unit_price).toString()
  })).sort((left, right) =>
    left.productId.localeCompare(right.productId)
    || left.quantity - right.quantity
    || left.unitPrice.localeCompare(right.unitPrice)
  );

  return existing.transaction_type === expected.transactionType
    && existing.customer_name === expected.customerName
    && existing.payment_method === expected.paymentMethod
    && Number(existing.subtotal) === expected.subtotal
    && Number(existing.tax) === expected.tax
    && Number(existing.discount_amount) === expected.discountAmount
    && Number(existing.discount_base_snapshot) === expected.discountBase
    && Number(existing.discount_rate_snapshot) === expected.discountRate
    && existing.guest_count === expected.guestCount
    && existing.discount_guest_count === expected.discountGuestCount
    && Number(existing.total) === expected.total
    && (existing.cash_received === null ? null : Number(existing.cash_received)) === expected.cashReceived
    && (existing.change_due === null ? null : Number(existing.change_due)) === expected.changeDue
    && JSON.stringify(existingItems) === JSON.stringify(normalizedItems(expected.items));
}
