import { useEffect } from "react";
import { NavIcon } from "@/components/ui/Icon";
import { downloadInvoicePdf, type InvoicePdfData } from "@/utils/invoicePdf";
import { formatAED } from "@/utils/format";
import localLogo from "@/assets/images/logo.webp";

interface InvoiceViewProps {
  data: InvoicePdfData;
  onClose: () => void;
}

/** Responsive, on-screen invoice preview with a "Download PDF" action. */
export function InvoiceView({ data, onClose }: InvoiceViewProps) {
  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", handleKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [onClose]);

  const logoSrc = data.logoUrl || localLogo;

  const metaRows: Array<{ label: string; value: string }> = [
    { label: "Invoice No", value: data.orderNo },
  ];
  if (data.dateTime) metaRows.push({ label: "Date", value: data.dateTime });
  if (data.tableNo) metaRows.push({ label: "Table", value: data.tableNo });
  if (data.paymentLabel) metaRows.push({ label: "Payment", value: data.paymentLabel });

  const totalRows: Array<{ label: string; value: string }> = [];
  if (data.subTotal != null) totalRows.push({ label: "Sub Total", value: formatAED(data.subTotal) });
  if (data.discount && data.discount !== 0) {
    totalRows.push({ label: "Discount", value: `- ${formatAED(Math.abs(data.discount))}` });
  }
  if (data.tax && data.tax !== 0) totalRows.push({ label: "Tax / VAT", value: formatAED(data.tax) });
  if (data.serviceCharge && data.serviceCharge !== 0) {
    totalRows.push({ label: "Service Charge", value: formatAED(data.serviceCharge) });
  }

  return (
    <div
      className="invoice-view"
      role="dialog"
      aria-modal="true"
      aria-label="Invoice"
      onClick={onClose}
    >
      <div className="invoice-view__sheet" onClick={(event) => event.stopPropagation()}>
        <div className="invoice-view__toolbar">
          <button
            type="button"
            className="btn btn-primary invoice-view__download"
            onClick={() => void downloadInvoicePdf(data)}
          >
            <NavIcon name="bill" />
            Download PDF
          </button>
          <button
            type="button"
            className="invoice-view__close"
            onClick={onClose}
            aria-label="Close invoice"
          >
            ×
          </button>
        </div>

        <article className="invoice">
          <header className="invoice__top">
            <div className="invoice__identity">
              <img src={logoSrc} alt="" className="invoice__logo" />
              <div className="invoice__identity-text">
                <h2>{data.restaurantName}</h2>
                {data.branchName && data.branchName !== data.restaurantName && <p>{data.branchName}</p>}
                {data.address && <p>{data.address}</p>}
                {data.phone && <p>Phone: {data.phone}</p>}
              </div>
            </div>
            <div className="invoice__title">
              <span className="invoice__title-text">INVOICE</span>
              <dl className="invoice__meta">
                {metaRows.map((row) => (
                  <div key={row.label}>
                    <dt>{row.label}</dt>
                    <dd>{row.value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </header>

          <div className="invoice__items">
            <table>
              <thead>
                <tr>
                  <th scope="col">#</th>
                  <th scope="col">Item</th>
                  <th scope="col">Qty</th>
                  <th scope="col">Unit Price</th>
                  <th scope="col">Amount</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((item, index) => (
                  <tr key={`${item.name}-${index}`}>
                    <td data-label="#">{index + 1}</td>
                    <td data-label="Item">{item.name}</td>
                    <td data-label="Qty">{item.quantity}</td>
                    <td data-label="Unit Price">
                      {item.unitPrice != null ? formatAED(item.unitPrice) : "—"}
                    </td>
                    <td data-label="Amount">{formatAED(item.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="invoice__bottom">
            {data.paid !== false && <span className="invoice__paid">PAID</span>}
            <dl className="invoice__totals">
              {totalRows.map((row) => (
                <div key={row.label}>
                  <dt>{row.label}</dt>
                  <dd>{row.value}</dd>
                </div>
              ))}
              <div className="invoice__grand">
                <dt>Grand Total</dt>
                <dd>{formatAED(data.total ?? 0)}</dd>
              </div>
            </dl>
          </div>

          <footer className="invoice__footer">
            <strong>{data.restaurantName}</strong>
            <span>Thank you for dining with us!</span>
            <small>This is a computer generated invoice.</small>
          </footer>
        </article>
      </div>
    </div>
  );
}
