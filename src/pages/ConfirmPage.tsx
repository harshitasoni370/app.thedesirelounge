import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { DigitalLoungeHomeLink, Header } from "@/components/layout/Header";
import { MenuBack } from "@/components/layout/MenuBack";
import { useSession } from "@/context/SessionContext";
import { NavIcon } from "@/components/ui/Icon";
import { readLocal } from "@/utils/storage";
import { formatAED, formatDateTimeInZone, formatPhone, formatTable, formatTimeInZone, parseApiDate } from "@/utils/format";
import { isBillSettled, isExcludedItem, ITEM_STATUS_LABELS, readItemStatus, type ItemStatus } from "@/utils/orderStatus";
import { InvoiceView } from "@/components/invoice/InvoiceView";
import type { InvoicePdfData } from "@/utils/invoicePdf";
import { getImageUrl } from "@/utils/imageUrl";
import { normalizeCustomerName } from "@/utils/customerName";
import {
  isAcceptedOrderStatus,
  isDeliveredOrderStatus,
  playOrderNotificationSound,
} from "@/utils/orderNotificationSound";
import { getOrderConfirmation } from "@/api/order.api";
import type { OrderConfirmation } from "@/types/api.types";
import type { PlacedOrder } from "@/types/cart.types";

const ORDER_KEY = "ff_last_order_v1";
const RESERVATION_KEY = "ff_last_reservation_v1";

interface StoredReservation {
  reservationNo?: string | null;
  moduleId?: string | null;
  moduleName?: string | null;
  tableName?: string | null;
  createdAt: string;
  reservationTitle?: string;
  reservationDateTime?: string;
  guestName?: string;
  countryCode?: string;
  mobile?: string;
  email?: string;
  guestCount?: number;
  reservationCategory?: string;
  specialRequest?: string;
  extraDetails?: Record<string, unknown> | null;
  returnTo?: string;
}

interface SummaryItem {
  key: string;
  name: string;
  qty: number;
  lineTotal: number;
  status: ItemStatus | null;
  reason?: string | null;
}

export function ConfirmPage() {
  const navigate = useNavigate();
  const { websiteConfig } = useSession();
  const [order, setOrder] = useState<PlacedOrder | null>(null);
  const [confirmation, setConfirmation] = useState<OrderConfirmation | null>(null);
  const [reservation, setReservation] = useState<StoredReservation | null>(null);
  const [refreshError, setRefreshError] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [invoiceData, setInvoiceData] = useState<InvoicePdfData | null>(null);
  const previousOrderStatus = useRef<{ status: string; accepted: boolean } | null>(null);

  useEffect(() => {
    const storedReservation = readLocal<StoredReservation | null>(RESERVATION_KEY, null);
    if (storedReservation) setReservation(storedReservation);

    const stored = readLocal<PlacedOrder | null>(ORDER_KEY, null);
    if (!stored) {
      if (!storedReservation) navigate("/");
      return;
    }
    setOrder(stored);
    previousOrderStatus.current = { status: "PLACED", accepted: false };

    if (!stored.orderId) return;

    let cancelled = false;
    let refreshing = false;
    const refreshOrder = async () => {
      if (refreshing) return;
      refreshing = true;
      try {
        const result = await getOrderConfirmation(stored.orderId!);
        if (!cancelled) {
          if (result) {
            const nextStatus = result.order.orderStatus?.trim() || "PLACED";
            const accepted = isAcceptedOrderStatus(nextStatus) || Boolean(result.order.acceptedDateTime);
            const previous = previousOrderStatus.current;
            if (previous && !isDeliveredOrderStatus(previous.status) && isDeliveredOrderStatus(nextStatus)) {
              playOrderNotificationSound("delivered");
            } else if (previous && !previous.accepted && accepted) {
              playOrderNotificationSound("accepted");
            }
            previousOrderStatus.current = { status: nextStatus, accepted };
            setConfirmation(result);
            setRefreshError(false);
          } else {
            console.error("Order confirmation API returned no order details");
            setRefreshError(true);
          }
        }
      } catch (err) {
        console.error("Could not refresh order confirmation", err);
        if (!cancelled) setRefreshError(true);
      } finally {
        refreshing = false;
      }
    };

    void refreshOrder();
    const refreshInterval = window.setInterval(() => void refreshOrder(), 60_000);
    const clockInterval = window.setInterval(() => setNow(Date.now()), 1_000);

    return () => {
      cancelled = true;
      window.clearInterval(refreshInterval);
      window.clearInterval(clockInterval);
    };
  }, [navigate]);

  if (!reservation && !order) return null;
  const reservationExtraDetails = reservation
    ? formatReservationExtraDetails(reservation.extraDetails)
    : [];
  const isWaiterCall = reservation?.reservationCategory === "CALL_WAITER";

  if (reservation && !order) {
    return (
      <main className="page">
        <div className="confirm-home">
          <DigitalLoungeHomeLink />
        </div>
        <div className="confirm confirm--bg">
          <section className="confirm__panel" aria-labelledby="reservation-confirm-title">
            <h1 id="reservation-confirm-title" className="confirm__title">
              {isWaiterCall ? "Service Request Sent!" : "Reservation Confirmed!"}
            </h1>
            <p className="confirm__thanks">Thank you for choosing Desire Sheesha Lounge.</p>
            <p className="confirm__lead">
              {isWaiterCall
                ? "Your request has been sent to the restaurant team."
                : "Your reservation has been created successfully. A confirmation email has been sent to you."}
            </p>

            <dl className="confirm__card">
              {!isWaiterCall && (
                <div className="confirm__row">
                  <dt><span className="confirm__row-icon" aria-hidden="true"><NavIcon name="clipboard" /></span><span>Reservation No.</span></dt>
                  <dd>{reservation.reservationNo || "—"}</dd>
                </div>
              )}
              {!isWaiterCall && (
                <div className="confirm__row">
                  <dt><span className="confirm__row-icon" aria-hidden="true"><NavIcon name="clipboard" /></span><span>Module</span></dt>
                  <dd>{reservation.moduleName || "—"}</dd>
                </div>
              )}
              <div className="confirm__row">
                <dt><span className="confirm__row-icon" aria-hidden="true"><NavIcon name="clipboard" /></span><span>{isWaiterCall ? "Request" : "Reservation"}</span></dt>
                <dd>{reservation.reservationTitle || reservation.moduleName || "—"}</dd>
              </div>
              {reservation.reservationCategory && (
                <div className="confirm__row">
                  <dt><span className="confirm__row-icon" aria-hidden="true"><NavIcon name="clipboard" /></span><span>{isWaiterCall ? "Request Type" : "Reservation Type"}</span></dt>
                  <dd>{reservation.reservationCategory.replace(/[_-]+/g, " ")}</dd>
                </div>
              )}
              {reservation.guestName && (
                <div className="confirm__row">
                  <dt><span className="confirm__row-icon" aria-hidden="true"><NavIcon name="user" /></span><span>Guest Name</span></dt>
                  <dd>{normalizeCustomerName("", "", reservation.guestName)}</dd>
                </div>
              )}
              {reservation.email && (
                <div className="confirm__row">
                  <dt><span className="confirm__row-icon" aria-hidden="true"><NavIcon name="clipboard" /></span><span>Email</span></dt>
                  <dd>{reservation.email}</dd>
                </div>
              )}
              {reservation.guestCount != null && (
                <div className="confirm__row">
                  <dt><span className="confirm__row-icon" aria-hidden="true"><NavIcon name="users" /></span><span>Guests</span></dt>
                  <dd>{reservation.guestCount}</dd>
                </div>
              )}
              <div className="confirm__row">
                <dt><span className="confirm__row-icon" aria-hidden="true"><NavIcon name="table" /></span><span>Table</span></dt>
                <dd>{formatTable(reservation.tableName)}</dd>
              </div>
              <div className="confirm__row">
                <dt><span className="confirm__row-icon" aria-hidden="true"><NavIcon name="clock" /></span><span>{isWaiterCall ? "Request Time" : "Reservation Time"}</span></dt>
                <dd>{formatTimeInZone(reservation.reservationDateTime || reservation.createdAt, websiteConfig?.timezone)}</dd>
              </div>
              <div className="confirm__row">
                <dt><span className="confirm__row-icon" aria-hidden="true"><NavIcon name="phone" /></span><span>Mobile Number</span></dt>
                <dd>{formatPhone(reservation.countryCode || websiteConfig?.countryCode || undefined, reservation.mobile)}</dd>
              </div>
              {reservation.specialRequest && (
                <div className="confirm__row">
                  <dt><span className="confirm__row-icon" aria-hidden="true"><NavIcon name="clipboard" /></span><span>Special Request</span></dt>
                  <dd>{reservation.specialRequest}</dd>
                </div>
              )}
              {reservationExtraDetails.map(([label, value]) => (
                <div className="confirm__row" key={label}>
                  <dt><span className="confirm__row-icon" aria-hidden="true"><NavIcon name="clipboard" /></span><span>{label}</span></dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>

            <p className="confirm__relax">
              <span className="confirm__heart" aria-hidden="true"><NavIcon name="heart" /></span>
              <span>We look forward to welcoming you.</span>
            </p>
          
          </section>
        </div>
      </main>
    );
  }

  if (!order) return null;

  const customer = order.customer;
  const orderDetails = confirmation?.order;
  const orderStatus = orderDetails?.orderStatus?.toUpperCase() || "PLACED";
  const isSettled = isBillSettled(orderStatus);
  const accepted = isSettled || orderStatus === "ACCEPTED" || Boolean(orderDetails?.acceptedDateTime);
  // getOrderConfirmationID sends restaurant-local times without an offset.
  const toInstant = (value?: string | null) => {
    if (!value) return null;
    const local = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(?::\d{2}(?:\.\d+)?)?$/.exec(value);
    return local ? formatDateTimeInZone(local[1], local[2], websiteConfig?.timezone) : value;
  };
  const formatOrderDisplayTime = (value?: string | null) =>
    formatTimeInZone(toInstant(value), websiteConfig?.timezone);
  // Server items carry the admin's accept/reject decision; fall back to the local cart.
  const serverItems: SummaryItem[] = (confirmation?.items ?? []).map((item) => ({
    key: item.itemName,
    name: item.itemName,
    qty: item.quantity,
    lineTotal: item.totalPrice,
    status: readItemStatus(item),
    reason: item.reason,
  }));
  // Use server items only when the response lists the whole order.
  const summaryItems: SummaryItem[] = serverItems.length >= order.items.length && serverItems.some((item) => item.status)
    ? serverItems
    : order.items.map((item) => ({
        key: item.id,
        name: item.variant ? `${item.name} (${item.variant})` : item.name,
        qty: item.qty,
        lineTotal: item.price * item.qty,
        status: null,
        reason: null,
      }));
  const summaryTotal = summaryItems.some((item) => isExcludedItem(item.status))
    ? orderDetails?.subTotal ??
      summaryItems.reduce((sum, item) => sum + (isExcludedItem(item.status) ? 0 : item.lineTotal), 0)
    : order.total;
  const acceptedAt = parseApiDate(toInstant(orderDetails?.acceptedDateTime));
  const estimatedReadyAt = parseApiDate(toInstant(orderDetails?.estimatedReadyDateTime)) ??
    (acceptedAt != null && orderDetails?.estimatedMinutes != null
      ? acceptedAt + orderDetails.estimatedMinutes * 60_000
      : null);
  const remainingMs = estimatedReadyAt == null ? null : Math.max(0, estimatedReadyAt - now);
  const summaryRows = isSettled ? summaryItems.filter((item) => !isExcludedItem(item.status)) : summaryItems;
  const orderDisplayNo =
    orderDetails?.orderNo || order.orderNo || orderDetails?.orderId || order.orderId || order.id || "—";
  const handleOpenInvoice = () => {
    setInvoiceData({
      restaurantName: websiteConfig?.siteName || websiteConfig?.companyName || "The Desire Sheesha Lounge",
      branchName: websiteConfig?.branchName,
      address: websiteConfig?.address,
      phone: websiteConfig?.phone,
      logoUrl: getImageUrl(websiteConfig?.logoUrl) ?? null,
      orderNo: orderDisplayNo,
      dateTime: formatOrderDisplayTime(orderDetails?.orderDateTime || order.createdAt),
      tableNo: orderDetails?.tableNo || customer.table,
      items: summaryRows.map((item) => ({
        name: item.name,
        quantity: item.qty,
        unitPrice: item.qty ? item.lineTotal / item.qty : null,
        amount: item.lineTotal,
      })),
      subTotal: orderDetails?.subTotal ?? null,
      total: summaryTotal,
    });
  };

  return (
    <>
    <main className="page">
      <Header />
      <MenuBack to="/categories" label="Back to Menu" />

      <div className="confirm confirm--bg">
        <section className="confirm__panel" aria-labelledby="confirm-title">
          <div className={`confirm__headline${isSettled ? " is-settled" : ""}`}>
            <h1 id="confirm-title" className="confirm__title">
              {isSettled ? "Order Complete" : orderStatus === "ACCEPTED" ? "Order Accepted" : "Order Received"}
            </h1>
            {isSettled && (
              <button
                type="button"
                className="btn btn-outline confirm__invoice-btn"
                onClick={handleOpenInvoice}
              >
                <NavIcon name="bill" />
                Invoice
              </button>
            )}
          </div>
          <p className="confirm__thanks">Thank you for dining with us.</p>
          <p className="confirm__lead">
            {isSettled
              ? "Your order is complete and the bill has been settled. We hope to see you again soon."
              : accepted
              ? "The restaurant has accepted your order and is preparing it."
              : "Your order is placed. Please wait while the restaurant accepts it."}
          </p>

          <section className={`order-tracking${accepted ? " is-accepted" : ""}`} aria-live="polite">
            <span className="order-tracking__status">
              <span className="order-tracking__dot" aria-hidden="true" />
              {orderDetails ? (isSettled ? "ORDER COMPLETE" : orderStatus) : "CHECKING STATUS"}
            </span>
            {!accepted && (
              <p className="order-tracking__message">
                Your order has not been accepted by the restaurant yet. Please wait; we are checking for updates every minute.
              </p>
            )}
            {!isSettled && accepted && orderDetails?.estimatedMinutes != null && (
              <div className="order-tracking__eta">
                <span>{remainingMs == null ? "Estimated preparation time" : "Estimated time remaining"}</span>
                <strong>
                  {remainingMs == null
                    ? `About ${orderDetails.estimatedMinutes} minutes`
                    : remainingMs === 0
                      ? "Ready soon"
                      : formatRemainingTime(remainingMs)}
                </strong>
              </div>
            )}
            {!isSettled && accepted && orderDetails?.estimatedMinutes == null && (
              <p className="order-tracking__message">Your order is being prepared. The restaurant will update the estimated time shortly.</p>
            )}
            {refreshError && (
              <p className="order-tracking__error" role="status">
                Could not refresh order status. We will try again in a minute.
              </p>
            )}
          </section>

          <dl className="confirm__card">
            {customer.name && (
              <div className="confirm__row">
                <dt><span className="confirm__row-icon" aria-hidden="true"><NavIcon name="user" /></span><span>Guest Name</span></dt>
                <dd>{normalizeCustomerName("", "", customer.name)}</dd>
              </div>
            )}
            <div className="confirm__row">
              <dt>
                <span className="confirm__row-icon" aria-hidden="true">
                  <NavIcon name="clipboard" />
                </span>
                <span>Order ID</span>
              </dt>
              <dd>{orderDetails?.orderNo || order.orderNo || orderDetails?.orderId || order.orderId || order.id || "—"}</dd>
            </div>
            <div className="confirm__row">
              <dt>
                <span className="confirm__row-icon" aria-hidden="true">
                  <NavIcon name="clock" />
                </span>
                <span>Order Time</span>
              </dt>
              <dd>{formatOrderDisplayTime(orderDetails?.orderDateTime || order.createdAt)}</dd>
            </div>
            {/* {customer.reservationDateTime && (
              <div className="confirm__row">
                <dt><span className="confirm__row-icon" aria-hidden="true"><NavIcon name="clock" /></span><span>Requested For</span></dt>
                <dd>{formatOrderDisplayTime(customer.reservationDateTime)}</dd>
              </div>
            )} */}
            <div className="confirm__row">
              <dt>
                <span className="confirm__row-icon" aria-hidden="true">
                  <NavIcon name="table" />
                </span>
                <span>Table Number</span>
              </dt>
              <dd>{formatTable(orderDetails?.tableNo || customer.table)}</dd>
            </div>
            <div className="confirm__row">
              <dt>
                <span className="confirm__row-icon" aria-hidden="true">
                  <NavIcon name="phone" />
                </span>
                <span>Mobile Number</span>
              </dt>
              <dd>{formatPhone(orderDetails?.countryCode || customer.countryCode || websiteConfig?.countryCode || undefined, orderDetails?.mobile || customer.phone)}</dd>
            </div>
            {customer.email && (
              <div className="confirm__row">
                <dt><span className="confirm__row-icon" aria-hidden="true"><NavIcon name="clipboard" /></span><span>Email</span></dt>
                <dd>{customer.email}</dd>
              </div>
            )}
            {customer.people && (
              <div className="confirm__row">
                <dt><span className="confirm__row-icon" aria-hidden="true"><NavIcon name="users" /></span><span>Guests</span></dt>
                <dd>{customer.people}</dd>
              </div>
            )}
            {reservation && (
              <>
                <div className="confirm__row">
                  <dt><span className="confirm__row-icon" aria-hidden="true"><NavIcon name="clipboard" /></span><span>Reservation No.</span></dt>
                  <dd>{reservation.reservationNo || "—"}</dd>
                </div>
                <div className="confirm__row">
                  <dt><span className="confirm__row-icon" aria-hidden="true"><NavIcon name="clipboard" /></span><span>Reservation</span></dt>
                  <dd>{reservation.reservationTitle || reservation.moduleName || "—"}</dd>
                </div>
                {reservation.reservationDateTime && (
                  <div className="confirm__row">
                    <dt><span className="confirm__row-icon" aria-hidden="true"><NavIcon name="clock" /></span><span>Reservation Time</span></dt>
                    <dd>{formatTimeInZone(reservation.reservationDateTime, websiteConfig?.timezone)}</dd>
                  </div>
                )}
                {reservation.specialRequest && (
                  <div className="confirm__row">
                    <dt><span className="confirm__row-icon" aria-hidden="true"><NavIcon name="clipboard" /></span><span>Reservation Request</span></dt>
                    <dd>{reservation.specialRequest}</dd>
                  </div>
                )}
                {reservationExtraDetails.map(([label, value]) => (
                  <div className="confirm__row" key={`reservation-${label}`}>
                    <dt><span className="confirm__row-icon" aria-hidden="true"><NavIcon name="clipboard" /></span><span>{label}</span></dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </>
            )}
            <div className="confirm__row">
              <dt><span className="confirm__row-icon" aria-hidden="true"><NavIcon name="clipboard" /></span><span>Order Status</span></dt>
              <dd>{orderDetails ? orderStatus : "Checking…"}</dd>
            </div>
            {orderDetails?.acceptedDateTime && (
              <div className="confirm__row">
                <dt><span className="confirm__row-icon" aria-hidden="true"><NavIcon name="clock" /></span><span>Accepted At</span></dt>
                <dd>{formatOrderDisplayTime(orderDetails.acceptedDateTime)}</dd>
              </div>
            )}
            {!isSettled && orderDetails?.estimatedReadyDateTime && (
              <div className="confirm__row">
                <dt><span className="confirm__row-icon" aria-hidden="true"><NavIcon name="clock" /></span><span>Estimated Ready</span></dt>
                <dd>{formatOrderDisplayTime(orderDetails.estimatedReadyDateTime)}</dd>
              </div>
            )}
            <div className="confirm__row">
              <dt><span className="confirm__row-icon" aria-hidden="true"><NavIcon name="clipboard" /></span><span>Subtotal</span></dt>
              <dd>{formatAED(summaryTotal)}</dd>
            </div>
          </dl>

          <p className="confirm__relax">
            <span className="confirm__heart" aria-hidden="true">
              <NavIcon name="heart" />
            </span>
            <span>
              Sit back, relax and enjoy your experience.
              <span className="confirm__relax-accent"> Our team will take care of the rest!</span>
            </span>
          </p>

          {!isSettled && (
            <div className="confirm__summary" id="order-summary">
              <div className="confirm__summary-head">
                <h2 className="confirm__summary-title">Order Summary</h2>
              </div>
              <ul className="confirm__summary-list">
                {summaryRows.map((item, index) => (
                  <li key={`${item.key}-${index}`} className={isExcludedItem(item.status) ? "is-rejected" : undefined}>
                    <span>
                      <span className="qty">{item.qty}</span>
                      <span className="customer-order__item-name">{item.name}</span>
                      {!isSettled && accepted && item.status && item.status !== "pending" && (
                        <em className={`item-status item-status--${item.status}`}>
                          {ITEM_STATUS_LABELS[item.status]}
                        </em>
                      )}
                      {isExcludedItem(item.status) && item.reason && (
                        <small className="item-reason">{item.reason}</small>
                      )}
                    </span>
                    <span className="customer-order__item-price">{formatAED(item.lineTotal)}</span>
                  </li>
                ))}
              </ul>
              <div className="confirm__summary-total">
                <span>Total</span>
                <strong>{formatAED(summaryTotal)}</strong>
              </div>
            </div>
          )}
        </section>
      </div>
    </main>
    {invoiceData && <InvoiceView data={invoiceData} onClose={() => setInvoiceData(null)} />}
    </>
  );
}

function formatRemainingTime(milliseconds: number): string {
  const totalMinutes = Math.ceil(milliseconds / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return hours > 0 ? `${hours}h ${minutes}m` : `${minutes} min`;
}

function formatReservationExtraDetails(
  details?: Record<string, unknown> | null
): Array<[string, string]> {
  if (!details) return [];

  return Object.entries(details)
    .filter(([key, value]) =>
      !["id", "name"].includes(key.toLowerCase()) &&
      (typeof value === "string" || typeof value === "number") &&
      String(value).trim().length > 0
    )
    .map(([key, value]) => [
      key
        .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
        .replace(/[_-]+/g, " ")
        .replace(/\b\w/g, (letter) => letter.toUpperCase()),
      String(value),
    ]);
}