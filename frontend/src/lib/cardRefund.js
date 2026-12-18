// Messages about money going back to the card (Jira DP-82). The backend answers a cancel
// or an approved return with cardRefund: { refunded: true, amount, cardLast4 } when the
// mock bank paid it back, or { refunded: false, reason } when it could not.
import { formatPrice } from '../data/products.js'

// Customer, after cancelling an order
export function cancelMessage(orderId, totalAmount, cardRefund) {
  if (cardRefund?.refunded) {
    return { type: 'success', text: `Order #${orderId} cancelled. ${formatPrice(cardRefund.amount)} was refunded to your card ending in ${cardRefund.cardLast4}. We emailed you the details.` }
  }
  return { type: 'info', text: `Order #${orderId} cancelled. ${formatPrice(totalAmount)} will be refunded to your card.` }
}

// Sales manager, after approving a return
export function approveMessage(refund) {
  const card = refund.cardRefund
  if (card?.refunded) {
    return { type: 'success', text: `Refund of ${formatPrice(card.amount)} paid back to the card ending in ${card.cardLast4}. ${refund.customer} is being emailed.` }
  }
  if (card && !card.refunded) {
    return { type: 'error', text: `Return approved, but the card refund failed: ${card.reason}` }
  }
  return { type: 'success', text: `Refund of ${formatPrice(refund.refundAmount)} approved. ${refund.customer} is being emailed.` }
}
