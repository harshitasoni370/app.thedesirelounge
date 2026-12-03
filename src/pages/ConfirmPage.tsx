import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { DigitalLoungeHomeLink, Header } from "@/components/layout/Header";
import { Stepper } from "@/components/checkout/Stepper";
import { useSession } from "@/context/SessionContext";
import { NavIcon } from "@/components/ui/Icon";
import { readLocal } from "@/utils/storage";
import { formatAED, formatOrderTime, formatPhone, formatTable, formatTimeInZone } from "@/utils/format";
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

export function ConfirmPage() {
  const navigate = useNavigate();
  const { websiteConfig } = useSession();
  const [order, setOrder] = useState<PlacedOrder | null>(null);
  const [confirmation, setConfirmation] = useState<OrderConfirmation | null>(null);
  const [reservation, setReservation] = useState<StoredReservation | null>(null);
  const [refreshError, setRefreshError] = useState(false);
  const [now, setNow] = useState(Date.now());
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

  if (reservation && !order) {
    return (
      <main className="page">
        <div className="confirm-home">
          <DigitalLoungeHomeLink />
        </div>
        <div className="confirm confirm--bg">
          {/* <Stepper active="confirmation" /> */}
          <section className="confirm__panel" aria-labelledby="reservation-confirm-title">
            <h1 id="reservation-confirm-title" className="confirm__title">Reservation Confirmed!</h1>
            <p className="confirm__thanks">Thank you for choosing Desire Sheesha Lounge.</p>
            <p className="confirm__lead">
              Your reservation has been created successfully. A confirmation email has been sent to you.
            </p>
            <span className="checkout__ornament confirm__ornament" aria-hidden="true" />

            <dl className="confirm__card">
              <div className="confirm__row">
                <dt><span className="confirm__row-icon" aria-hidden="true"><NavIcon name="clipboard" /></span><span>Reservation No.</span></dt>
                <dd>{reservation.reservationNo || "—"}</dd>
              </div>
              <div className="confirm__row">
                <dt><span className="confirm__row-icon" aria-hidden="true"><NavIcon name="clipboard" /></span><span>Module</span></dt>
                <dd>{reservation.moduleName || "—"}</dd>
              </div>
              <div className="confirm__row">
                <dt><span className="confirm__row-icon" aria-hidden="true"><NavIcon name="clipboard" /></span><span>Reservation</span></dt>
                <dd>{reservation.reservationTitle || reservation.moduleName || "—"}</dd>
              </div>
              {reservation.reservationCategory && (
                <div className="confirm__row">
                  <dt><span className="confirm__row-icon" aria-hidden="true"><NavIcon name="clipboard" /></span><span>Reservation Type</span></dt>
                  <dd>{reservation.reservationCategory.replace(/[_-]+/g, " ")}</dd>
                </div>
              )}
              {reservation.guestName && (
                <div className="confirm__row">
                  <dt><span className="confirm__row-icon" aria-hidden="true"><NavIcon name="user" /></span><span>Guest Name</span></dt>
                  <dd>{reservation.guestName}</dd>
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
                <dt><span className="confirm__row-icon" aria-hidden="true"><NavIcon name="clock" /></span><span>Reservation Time</span></dt>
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
  const accepted = orderStatus === "ACCEPTED" || Boolean(orderDetails?.acceptedDateTime);
  const acceptedAt = parseOrderDate(orderDetails?.acceptedDateTime);
  const estimatedReadyAt = parseOrderDate(orderDetails?.estimatedReadyDateTime) ??
    (acceptedAt != null && orderDetails?.estimatedMinutes != null
      ? acceptedAt + orderDetails.estimatedMinutes * 60_000
      : null);
  const remainingMs = estimatedReadyAt == null ? null : Math.max(0, estimatedReadyAt - now);

  return (
    <main className="page">
      <Header />

      <div className="confirm confirm--bg">
        <Stepper active="confirmation" />

        <section className="confirm__panel" aria-labelledby="confirm-title">
          <h1 id="confirm-title" className="confirm__title">
            {orderStatus === "ACCEPTED" ? "Order Accepted" : "Order Received"}
          </h1>
          <p className="confirm__thanks">Thank you for dining with us.</p>
          <p className="confirm__lead">
            {accepted
              ? "The restaurant has accepted your order and is preparing it."
              : "Your order is placed. Please wait while the restaurant accepts it."}
          </p>
          <span className="checkout__ornament confirm__ornament" aria-hidden="true" />

          <section className={`order-tracking${accepted ? " is-accepted" : ""}`} aria-live="polite">
            <span className="order-tracking__status">
              <span className="order-tracking__dot" aria-hidden="true" />
              {orderDetails ? orderStatus : "CHECKING STATUS"}
            </span>
            {!accepted && (
              <p className="order-tracking__message">
                Your order has not been accepted by the restaurant yet. Please wait; we are checking for updates every minute.
              </p>
            )}
            {accepted && orderDetails?.estimatedMinutes != null && (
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
            {accepted && orderDetails?.estimatedMinutes == null && (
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
                <dd>{customer.name}</dd>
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
            {orderDetails?.estimatedReadyDateTime && (
              <div className="confirm__row">
                <dt><span className="confirm__row-icon" aria-hidden="true"><NavIcon name="clock" /></span><span>Estimated Ready</span></dt>
                <dd>{formatOrderDisplayTime(orderDetails.estimatedReadyDateTime)}</dd>
              </div>
            )}
            <div className="confirm__row">
              <dt><span className="confirm__row-icon" aria-hidden="true"><NavIcon name="clipboard" /></span><span>Subtotal</span></dt>
              <dd>{formatAED(order.total)}</dd>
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

          <div className="confirm__actions">
            <Link to="/categories" className="btn btn-outline confirm__btn">
              <NavIcon name="home" />
              Back to Menu
            </Link>
            {/* <Link to="/pay-bill" className="btn btn-primary confirm__btn">
              Pay Bill
            </Link> */}
            <a href="#order-summary" className="btn btn-primary confirm__btn">
              <NavIcon name="clipboard" />
              View Order
            </a>
          </div>

          <div className="confirm__summary" id="order-summary">
            <h2 className="confirm__summary-title">Order Summary</h2>
            <ul className="confirm__summary-list">
              {order.items.map((item, index) => (
                <li key={`${item.id}-${index}`}>
                  <span><span className="qty">{item.qty}×</span>{item.name}{item.variant ? ` (${item.variant})` : ""}</span>
                  <span>{formatAED(item.price * item.qty)}</span>
                </li>
              ))}
            </ul>
            <div className="confirm__summary-total">
              <span>Total</span>
              <strong>{formatAED(order.total)}</strong>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}

function parseOrderDate(value?: string | null): number | null {
  if (!value) return null;
  const timestamp = new Date(value.includes(" ") ? value.replace(" ", "T") : value).getTime();
  return Number.isNaN(timestamp) ? null : timestamp;
}

function formatOrderDisplayTime(value?: string | null): string {
  const timestamp = parseOrderDate(value);
  return timestamp == null ? "—" : formatOrderTime(new Date(timestamp).toISOString());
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