import { useState } from "react";
import { Link } from "react-router-dom";
import { Header } from "@/components/layout/Header";
import { MenuBack } from "@/components/layout/MenuBack";
import { formatAED, formatTable } from "@/utils/format";
import { readLocal } from "@/utils/storage";
import type { PlacedOrder } from "@/types/cart.types";

const ORDER_KEY = "ff_last_order_v1";

type DemoResult = "success" | "failed" | null;

export function AFSPaymentDemoPage() {
  const [order] = useState<PlacedOrder | null>(() => readLocal<PlacedOrder | null>(ORDER_KEY, null));
  const [result, setResult] = useState<DemoResult>(null);

  if (!order) {
    return (
      <main className="page payment-page">
        <Header />
        <MenuBack to="/pay-bill" label="Back to bill" />
        <section className="payment-empty">
          <h1>Payment preview unavailable</h1>
          <p>Place an order first to open the AFS payment preview.</p>
          <Link to="/categories" className="btn btn-primary">Browse Menu</Link>
        </section>
      </main>
    );
  }

  const billNumber = order.orderNo || order.orderId || order.id;
  const table = order.tableNumber || order.customer.table;

  return (
    <main className="page payment-page">
      <Header />
      <MenuBack to="/pay-bill" label="Back to bill" />

      <div className="payment-shell">
        <header className="payment-heading">
          <p className="checkout__eyebrow">AFS payment · Demo</p>
          <h1>Complete your payment</h1>
          <p>This is a front-end preview of the hosted payment page.</p>
          <span className="checkout__ornament" aria-hidden="true" />
        </header>

        <section className="payment-bill" aria-label="Order payment details">
          <div className="payment-bill__top">
            <span>Amount due</span>
            <strong>{formatAED(order.total)}</strong>
          </div>
          <dl>
            <div><dt>Bill / Order</dt><dd>{billNumber}</dd></div>
            <div><dt>Table</dt><dd>{formatTable(table)}</dd></div>
          </dl>
        </section>

        <section className="payment-demo" aria-labelledby="afs-demo-title">
          <div className="payment-demo__brand">
            <span className="payment-demo__brand-mark" aria-hidden="true">AFS</span>
            <span>Hosted checkout preview</span>
          </div>
          <h2 id="afs-demo-title">
            {result === "success"
              ? "Demo payment approved"
              : result === "failed"
                ? "Demo payment declined"
                : "AFSPay demo checkout"}
          </h2>
          <p role={result ? "status" : undefined}>
            {result
              ? "This result is simulated only. No money was charged, and your order has not been marked as paid."
              : "The real hosted payment form will appear here after the backend API is connected. This demo does not request card details or contact AFS."}
          </p>
          <div className="payment-demo__amount">
            <span>Order amount</span>
            <strong>{formatAED(order.total)}</strong>
          </div>
          {result ? (
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => setResult(null)}
            >
              Run demo again
            </button>
          ) : (
            <div className="payment-demo__actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setResult("success")}
              >
                Simulate successful payment
              </button>
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => setResult("failed")}
              >
                Simulate declined payment
              </button>
            </div>
          )}
        </section>

        <p className="payment-disclaimer">
          Demo only — no real payment is taken and no payment status is saved.
        </p>
        <Link to="/pay-bill" className="payment-history-link">Return to payment options</Link>
      </div>
    </main>
  );
}
