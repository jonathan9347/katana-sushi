export function getPickupCompletionTransactionNumber(orderNumber: string) {
  return `POS-PICKUP-${orderNumber}`;
}
