import { Fragment, useEffect, useRef, useState } from "react";
import { Link, Navigate, useLocation } from "react-router-dom";
import { getCustomerByMobile } from "@/api/customer.api";
import { getCustomerOrders, type CustomerOrder } from "@/api/order.api";
import { Header } from "@/components/layout/Header";
import { MenuBack } from "@/components/layout/MenuBack";
import { NavIcon } from "@/components/ui/Icon";
import { Loader } from "@/components/ui/StatusStates";
import { useCustomerAuth } from "@/context/CustomerAuthContext";
import { useSession } from "@/context/SessionContext";
import { useAppSelector } from "@/store/hooks";
import { selectCheckDeviceStatus, selectReturningCustomer } from "@/store/slices/qrContextSlice";
import type { PlacedOrder } from "@/types/cart.types";
import { formatAED, formatTable, formatTimeInZone, parseApiDate } from "@/utils/format";
import { URLS } from "@/config/urls";
import { isBillSettled, isExcludedItem, ITEM_STATUS_LABELS } from "@/utils/orderStatus";
import {
  isAcceptedOrderStatus,
  isDeliveredOrderStatus,
  playOrderNotificationSound,
} from "@/utils/orderNotificationSound";
import { readLocal } from "@/utils/storage";

const ORDER_KEY = "ff_last_order_v1";

export function OrdersPage() {
  const location = useLocation();
  const { session, websiteConfig } = useSession();
  const { customer, token, isLoading: isCustomerLoading } = useCustomerAuth();
  const returningCustomer = useAppSelector(selectReturningCustomer);
  const deviceStatus = useAppSelector(selectCheckDeviceStatus);
  const [storedOrder] = useState<PlacedOrder | null>(() => readLocal<PlacedOrder | null>(ORDER_KEY, null));
  const [orders, setOrders] = useState<CustomerOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [now, setNow] = useState(Date.now());
  const resolvedCustomerId = useRef<string | null>(null);
  const refreshing = useRef(false);
  const previousOrderStatuses = useRef<Map<string, { status: string; accepted: boolean }>>(
    new Map(
      storedOrder?.orderId
        ? [[storedOrder.orderId, { status: "PLACED", accepted: false }]]
        : []
    )
  );

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, []);

  const all = new URLSearchParams(location.search).get("all") === "true";
  const companyId = session.companyId || websiteConfig?.companyId || "";
  const customerId =
    (all ? customer?.customerId : returningCustomer?.customerId) ||
    (!all ? storedOrder?.customerId || resolvedCustomerId.current : "") ||
    "";
  const mobile = all
    ? customer?.mobile || ""
    : returningCustomer?.mobile || storedOrder?.customer.phone || "";
  const countryCode = all
    ? customer?.countryCode || "+971"
    : returningCustomer?.countryCode || storedOrder?.customer.countryCode || "+971";

  useEffect(() => {
    let cancelled = false;

    const loadOrders = async () => {
      if (refreshing.current) return;
      refreshing.current = true;
      setLoading(true);
      setError(null);

      if (all && (isCustomerLoading || !customer || !token)) {
        setOrders([]);
        setLoading(false);
        refreshing.current = false;
        return;
      }

      if (!companyId) {
        setError("Restaurant details are not available. Please reopen the menu and try again.");
        setLoading(false);
        refreshing.current = false;
        return;
      }

      if (!customerId && deviceStatus === "loading") {
        setLoading(false);
        refreshing.current = false;
        return;
      }

      try {
        let lookupCustomerId = customerId;
        if (!lookupCustomerId && mobile && !all) {
          const customer = await getCustomerByMobile({
            companyId,
            countryCode,
            mobile: mobile.replace(/\D/g, ""),
          });
          lookupCustomerId = customer?.customerId || "";
          if (lookupCustomerId) resolvedCustomerId.current = lookupCustomerId;
        }

        if (cancelled) return;
        if (!lookupCustomerId) {
          setError(
            all
              ? "We could not verify your customer profile. Please sign in again."
              : mobile
              ? "We could not find your customer profile. Please try again shortly."
              : "Place an order or sign in to view your orders."
          );
          setOrders([]);
          return;
        }

        const result = await getCustomerOrders(companyId, lookupCustomerId, all, all ? token : undefined);
        if (!cancelled) {
          const nextStatuses = new Map<string, { status: string; accepted: boolean }>();
          let delivered = false;
          let accepted = false;
          result.forEach((order) => {
            const status = order.orderStatus?.trim() || "Placed";
            const isAccepted = isAcceptedOrderStatus(status) || Boolean(order.acceptedDateTime);
            const previousStatus = previousOrderStatuses.current.get(order.orderId);
            if (
              previousStatus &&
              !isDeliveredOrderStatus(previousStatus.status) &&
              isDeliveredOrderStatus(status)
            ) {
              delivered = true;
            } else if (previousStatus && !previousStatus.accepted && isAccepted) {
              accepted = true;
            }
            nextStatuses.set(order.orderId, { status, accepted: isAccepted });
          });
          previousOrderStatuses.current = nextStatuses;
          setOrders(result);
          if (delivered) playOrderNotificationSound("delivered");
          else if (accepted) playOrderNotificationSound("accepted");
        }
      } catch (loadError) {
        console.error("Could not load customer orders", loadError);
        if (!cancelled) {
          setError("Could not load your orders. Please check your connection and try again.");
          setOrders([]);
        }
      } finally {
        refreshing.current = false;
        if (!cancelled) setLoading(false);
      }
    };

    void loadOrders();
    const refreshInterval = window.setInterval(() => void loadOrders(), 20_000);
    return () => {
      cancelled = true;
      window.clearInterval(refreshInterval);
    };
  }, [all, companyId, countryCode, customer, customerId, deviceStatus, isCustomerLoading, mobile, refreshKey, token]);

  const localOrder =
    storedOrder &&
    (!all || Boolean(customer?.customerId)) &&
    matchesReturningCustomer(storedOrder, all ? customer : returningCustomer)
      ? toCustomerOrder(storedOrder)
      : null;
  const hasLocalOrderFromServer = Boolean(
    localOrder && orders.some((order) => order.orderId === localOrder.orderId)
  );
  const displayedOrders =
    localOrder && !hasLocalOrderFromServer
      ? [localOrder, ...orders]
      : orders;

  if (all && isCustomerLoading) {
    return <main className="page"><Header /><Loader label="Checking your sign-in…" /></main>;
  }

  if (all && (!customer || !token)) {
    const loginParams = new URLSearchParams(location.search);
    loginParams.delete("all");
    loginParams.set("auth", "login");
    loginParams.delete("returnTo");
    return <Navigate to={`/checkout?${loginParams.toString()}`} replace />;
  }

  return (
    <main className="page">
      <Header />
      <MenuBack to={`/categories${location.search}`} label="Back" />
      <div className="confirm confirm--bg orders-page">
        <header className="orders-page__header">
          <p className="orders-page__eyebrow">{all ? "Order History" : "Order Updates"}</p>
          <h1 className="confirm__title">{all ? "My Orders" : "Your Order"}</h1>
          <p className="confirm__lead">
            {all
              ? "View your previous and current orders."
              : "Your order details and preparation timing will appear here."}
          </p>
          <div className="orders-page__actions">
            <Link to={`/categories${location.search}`} className="btn btn-primary orders-page__menu">
              Explore Menu
            </Link>
            <button
              type="button"
              className="btn btn-outline orders-page__refresh"
              onClick={() => setRefreshKey((value) => value + 1)}
              disabled={loading}
            >
              Refresh orders
            </button>
          </div>
          {/* <Link to="/payments" className="btn btn-outline orders-page__refresh">My payments</Link> */}
        </header>

        {error && (
          <div className="orders-page__error" role="alert">
            <p>{error}</p>
            <button type="button" onClick={() => setRefreshKey((value) => value + 1)}>
              Try again
            </button>
          </div>
        )}

        {loading && displayedOrders.length === 0 && <Loader label="Loading your orders…" />}

        {displayedOrders.length > 0 && (
          <>
            {loading && localOrder && !hasLocalOrderFromServer && (
              <p className="orders-page__sync" role="status">
                Showing your latest order while your order history syncs.
              </p>
            )}
            <div className="customer-orders">
              {displayedOrders.map((order, index) => (
                <CustomerOrderCard
                  key={`${order.orderId}-${index}`}
                  order={order}
                  now={now}
                  timeZone={websiteConfig?.timezone}
                />
              ))}
            </div>
          </>
        )}

        {!loading && !error && displayedOrders.length === 0 && (
          <section className="orders-page__empty">
            <h2>No orders yet</h2>
            <p>Your placed orders will appear here.</p>
            <Link to="/categories" className="btn btn-primary">Explore Menu</Link>
          </section>
        )}
      </div>
    </main>
  );
}

function CustomerOrderCard({
  order,
  now,
  timeZone,
}: {
  order: CustomerOrder;
  now: number;
  timeZone?: string | null;
}) {
  const formatDateTime = (value: string | null) => formatTimeInZone(value, timeZone);
  const isSettled = isBillSettled(order.orderStatus);
  const billedItems = order.items.filter((item) => !isExcludedItem(item.status));
  const hasExcludedItems = billedItems.length < order.items.length;
  const displayItems = isSettled ? billedItems : order.items;
  const total = order.grandTotal ?? order.subTotal;
  // Backend already generates the settled bill — we only link to it.
  const invoiceUrl = getInvoiceUrl(order.invoicePath);
  const acceptedAt = parseApiDate(order.acceptedDateTime);
  const estimatedReadyAt =
    parseApiDate(order.estimatedReadyDateTime) ??
    (acceptedAt != null && order.estimatedMinutes != null
      ? acceptedAt + order.estimatedMinutes * 60_000
      : null);
  const status = order.orderStatus || "Placed";
  const normalizedStatus = status.toUpperCase();
  const isCancelled = normalizedStatus.includes("CANCEL");
  const isReady = ["READY", "COMPLETED", "DELIVERED", "SERVED"].some((value) => normalizedStatus.includes(value));
  const isAccepted =
    !isCancelled &&
    (isSettled ||
      Boolean(order.acceptedDateTime) ||
      ["ACCEPT", "PREPAR", "READY", "COMPLETED", "DELIVERED", "SERVED"].some((value) =>
        normalizedStatus.includes(value)
      ));
  const showStatusColumn = isAccepted && !isSettled;
  const remainingMs = estimatedReadyAt == null ? null : Math.max(0, estimatedReadyAt - now);
  const totalPreparationMs =
    order.estimatedMinutes != null
      ? order.estimatedMinutes * 60_000
      : acceptedAt != null && estimatedReadyAt != null
        ? Math.max(0, estimatedReadyAt - acceptedAt)
        : 0;
  const elapsedMs =
    acceptedAt == null ? 0 : Math.max(0, Math.min(totalPreparationMs, now - acceptedAt));
  const progress = totalPreparationMs > 0
    ? Math.min(100, Math.max(0, (elapsedMs / totalPreparationMs) * 100))
    : 0;

  return (
    <>
      <article className="customer-order">
      <header className="customer-order__header">
        <div>
          <p className="customer-order__label">Order number</p>
          <h2>{order.orderNo || order.orderId}</h2>
        </div>
        <div className="customer-order__header-actions">
          <span
            className={`customer-order__status${isSettled ? " is-complete" : ""}${!isSettled && isAccepted ? " is-accepted" : ""}${isCancelled ? " is-cancelled" : ""}`}
          >
            {isSettled ? "Order Complete" : status}
          </span>
          {isSettled && invoiceUrl && (
            <button
              type="button"
              className="customer-order__invoice-btn"
              onClick={() => window.open(invoiceUrl, "_blank", "noopener,noreferrer")}
            >
              <NavIcon name="bill" />
              Invoice
            </button>
          )}
        </div>
      </header>

      <section
        className={`customer-order__tracking${isAccepted ? " is-accepted" : ""}${isCancelled ? " is-cancelled" : ""}`}
        aria-live="polite"
      >
        {isSettled ? (
          <div className="customer-order__complete">
            <span className="customer-order__complete-check" aria-hidden="true">
              <NavIcon name="check" />
            </span>
            <div className="customer-order__complete-text">
              <strong>Thank you for dining with us!</strong>
              <span>Your order is complete and the bill has been settled. We hope to see you again soon.</span>
            </div>
          </div>
        ) : isCancelled ? (
          <>
            <strong>Order cancelled</strong>
            <span>This order will not be prepared.</span>
          </>
        ) : isReady ? (
          <>
            <strong>Your order is ready</strong>
            <span>Please enjoy your meal.</span>
          </>
        ) : isAccepted ? (
          <>
            <div className="order-timer">
              <span className="order-timer__label">
                {remainingMs != null ? "Estimated time remaining" : "Preparing your order"}
              </span>
              <strong className="order-timer__clock" role="timer" aria-live="off">
                {remainingMs != null
                  ? remainingMs === 0
                    ? "Ready soon"
                    : formatClock(remainingMs)
                  : acceptedAt != null
                    ? formatClock(now - acceptedAt)
                    : "Being prepared"}
              </strong>
              <span className="order-timer__note">
                {estimatedReadyAt != null
                  ? `Estimated ready at ${formatDateTime(new Date(estimatedReadyAt).toISOString())}`
                  : acceptedAt != null
                    ? "Time since your order was accepted"
                    : "We’re checking for updates."}
              </span>
            </div>
            {remainingMs != null && (
              <div
                className="customer-order__progress"
                role="progressbar"
                aria-label="Order preparation progress"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(progress)}
              >
                <span style={{ width: `${progress}%` }} />
              </div>
            )}
          </>
        ) : (
          <>
            <strong>Waiting for restaurant to accept</strong>
            <span>Your order was placed at {formatDateTime(order.orderDateTime)}. We’re checking for updates.</span>
          </>
        )}
      </section>

      <dl className="customer-order__details">
        <div>
          <dt>Placed</dt>
          <dd>{formatDateTime(order.orderDateTime)}</dd>
        </div>
        {order.acceptedDateTime && (
          <div>
            <dt>Accepted</dt>
            <dd>{formatDateTime(order.acceptedDateTime)}</dd>
          </div>
        )}
        {!isSettled && estimatedReadyAt != null && (
          <div>
            <dt>Estimated ready</dt>
            <dd>{formatDateTime(new Date(estimatedReadyAt).toISOString())}</dd>
          </div>
        )}
        {order.tableNo && (
          <div>
            <dt>Table</dt>
            <dd>{formatTable(order.tableNo)}</dd>
          </div>
        )}
      </dl>

      {displayItems.length > 0 && (
        <div className="customer-order__items-wrap">
          <table className="customer-order__items-table" aria-label="Order items">
            <thead>
              <tr>
                <th scope="col">Item</th>
                <th scope="col">Qty</th>
                {showStatusColumn && <th scope="col">Status</th>}
                <th scope="col" className="is-numeric">Amount</th>
              </tr>
            </thead>
            <tbody>
              {displayItems.map((item, index) => {
                const excluded = isExcludedItem(item.status);
                const reason = excluded ? item.reason : null;
                const rowClass =
                  [excluded ? "is-rejected" : null, reason ? "has-reason" : null]
                    .filter(Boolean)
                    .join(" ") || undefined;
                return (
                  <Fragment key={`${item.itemName}-${index}`}>
                    <tr className={rowClass}>
                      <td className="customer-order__item-name" data-label="Item">{item.itemName}</td>
                      <td data-label="Qty">{item.quantity}</td>
                      {showStatusColumn && (
                        <td data-label="Status">
                          {item.status && item.status !== "pending" ? (
                            <span className={`item-status item-status--${item.status}`}>
                              {ITEM_STATUS_LABELS[item.status]}
                            </span>
                          ) : (
                            <span className="customer-order__item-nostatus">—</span>
                          )}
                        </td>
                      )}
                      <td className="customer-order__item-price is-numeric" data-label="Amount">
                        {formatLineTotal(item)}
                      </td>
                    </tr>
                    {reason ? (
                      <tr className="customer-order__item-reason-row">
                        <td colSpan={showStatusColumn ? 4 : 3}>
                          <small className="item-reason">{reason}</small>
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {total != null && (
        <div className="customer-order__total">
          <span>{isSettled ? "Total paid" : hasExcludedItems ? "Total (rejected items not charged)" : "Total"}</span>
          <strong>{formatAED(total)}</strong>
        </div>
      )}
      </article>
    </>
  );
}

function toCustomerOrder(order: PlacedOrder): CustomerOrder {
  return {
    orderId: order.orderId || order.id,
    customerId: order.customerId || null,
    orderNo: order.orderNo || null,
    orderDateTime: order.createdAt,
    tableNo: order.tableNumber,
    countryCode: order.customer.countryCode,
    mobile: order.customer.phone,
    subTotal: order.total,
    discount: null,
    tax: null,
    serviceCharge: null,
    orderStatus: "Placed",
    acceptedDateTime: null,
    estimatedMinutes: null,
    estimatedReadyDateTime: null,
    grandTotal: order.total,
    paymentMethod: order.payment,
    paymentStatus: null,
    paymentReference: null,
    items: order.items.map((item) => ({
      itemName: item.name,
      quantity: item.qty,
      unitPrice: item.price,
      totalPrice: item.price * item.qty,
    })),
    invoicePath: null,
    isLocalOrder: true,
  };
}

function matchesReturningCustomer(
  order: PlacedOrder,
  returningCustomer: {
    customerId?: string | null;
    mobile?: string | null;
    countryCode?: string | null;
  } | null
): boolean {
  if (!returningCustomer) return true;
  if (order.customerId && returningCustomer.customerId) {
    return order.customerId === returningCustomer.customerId;
  }

  const orderMobile = order.customer.phone.replace(/\D/g, "");
  const customerMobile = returningCustomer.mobile?.replace(/\D/g, "") || "";
  const orderCountryCode = order.customer.countryCode.replace(/\D/g, "");
  const customerCountryCode = returningCustomer.countryCode?.replace(/\D/g, "") || "";
  return Boolean(
    orderMobile &&
      customerMobile &&
      orderMobile === customerMobile &&
      (!orderCountryCode || !customerCountryCode || orderCountryCode === customerCountryCode)
  );
}

function formatLineTotal(item: CustomerOrder["items"][number]): string {
  const lineTotal = item.totalPrice ?? (item.unitPrice == null ? null : item.unitPrice * item.quantity);
  return lineTotal == null ? "—" : formatAED(lineTotal);
}

/**
 * Invoice PDFs live on the API host (e.g. "https://host/Assets/DownlodeInvoice/x.pdf"),
 * not on the image CDN — so rebuild the URL from the configured API base.
 */
function getInvoiceUrl(path?: string | null): string | null {
  if (!path) return null;
  const pathOnly = path.replace(/^https?:\/\/[^/]+/i, "");
  const base = URLS.api.base.replace(/\/api\/?$/i, "");
  return `${base}${pathOnly.startsWith("/") ? "" : "/"}${pathOnly}`;
}

/** 05:09, or 1:05:09 after an hour. */
function formatClock(milliseconds: number): string {
  const totalSeconds = Math.max(0, Math.floor(milliseconds / 1_000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = String(Math.floor((totalSeconds % 3600) / 60)).padStart(2, "0");
  const seconds = String(totalSeconds % 60).padStart(2, "0");
  return hours > 0 ? `${hours}:${minutes}:${seconds}` : `${minutes}:${seconds}`;
}