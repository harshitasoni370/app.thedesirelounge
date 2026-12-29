import { jsPDF } from "jspdf";
import { formatAED } from "@/utils/format";
import localLogo from "@/assets/images/logo.webp";

export interface InvoicePdfItem {
  name: string;
  quantity: number;
  unitPrice?: number | null;
  amount: number;
}

export interface InvoicePdfData {
  restaurantName: string;
  branchName?: string | null;
  address?: string | null;
  phone?: string | null;
  logoUrl?: string | null;
  orderNo: string;
  dateTime?: string | null;
  tableNo?: string | null;
  paymentLabel?: string | null;
  paid?: boolean;
  items: InvoicePdfItem[];
  subTotal?: number | null;
  discount?: number | null;
  tax?: number | null;
  serviceCharge?: number | null;
  total?: number | null;
}

type Rgb = readonly [number, number, number];

const ACCENT: Rgb = [217, 102, 20];
const INK: Rgb = [26, 26, 26];
const MUTED: Rgb = [122, 122, 122];
const LIGHT: Rgb = [246, 242, 238];
const LINE: Rgb = [226, 222, 218];
const GREEN: Rgb = [30, 150, 90];

interface LoadedLogo {
  dataUrl: string;
  format: "PNG";
  width: number;
  height: number;
}

/**
 * Loads an image and re-encodes it as a PNG data URL. Going through a canvas
 * strips the original format (jsPDF cannot embed WEBP) and works for any
 * same-origin / CORS-enabled source.
 */
function loadImageAsPng(url: string): Promise<LoadedLogo | null> {
  return new Promise((resolve) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => {
      try {
        const sourceWidth = image.naturalWidth || image.width;
        const sourceHeight = image.naturalHeight || image.height;
        if (!sourceWidth || !sourceHeight) {
          resolve(null);
          return;
        }
        // Downscale large logos so the exported PDF stays light.
        const maxSize = 360;
        const scale = Math.min(1, maxSize / Math.max(sourceWidth, sourceHeight));
        const width = Math.max(1, Math.round(sourceWidth * scale));
        const height = Math.max(1, Math.round(sourceHeight * scale));
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext("2d");
        if (!context) {
          resolve(null);
          return;
        }
        context.drawImage(image, 0, 0, width, height);
        resolve({ dataUrl: canvas.toDataURL("image/png"), format: "PNG", width, height });
      } catch {
        resolve(null);
      }
    };
    image.onerror = () => resolve(null);
    image.src = url;
  });
}

/** Tries each candidate in order and returns the first logo that loads. */
async function loadLogo(candidates: Array<string | null | undefined>): Promise<LoadedLogo | null> {
  for (const url of candidates) {
    if (!url) continue;
    const logo = await loadImageAsPng(url);
    if (logo) return logo;
  }
  return null;
}

/** Builds a settled-order invoice and opens/downloads it as a PDF. */
export async function downloadInvoicePdf(data: InvoicePdfData): Promise<void> {
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 40;
  const rightX = pageWidth - marginX;
  const contentW = pageWidth - marginX * 2;
  const bandH = 60;
  const bandY = pageHeight - bandH;

  const setFill = (c: Rgb) => doc.setFillColor(c[0], c[1], c[2]);
  const setText = (c: Rgb) => doc.setTextColor(c[0], c[1], c[2]);
  const setDraw = (c: Rgb) => doc.setDrawColor(c[0], c[1], c[2]);

  // ---- Top accent bar
  setFill(ACCENT);
  doc.rect(0, 0, pageWidth, 6, "F");

  const logo = await loadLogo([data.logoUrl, localLogo]);

  // ---- Header: logo + restaurant identity (left) / INVOICE + meta (right)
  const headerTop = 40;
  let textX = marginX;
  let logoBottom = headerTop;
  if (logo) {
    const ratio = Math.min(150 / logo.width, 54 / logo.height, 1);
    const lw = Math.max(1, logo.width * ratio);
    const lh = Math.max(1, logo.height * ratio);
    try {
      doc.addImage(logo.dataUrl, logo.format, marginX, headerTop, lw, lh);
      textX = marginX + lw + 14;
      logoBottom = headerTop + lh;
    } catch {
      textX = marginX;
    }
  }

  setText(INK);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(17);
  doc.text(data.restaurantName, textX, headerTop + 14);

  let ny = headerTop + 32;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  setText(MUTED);
  if (data.branchName && data.branchName !== data.restaurantName) {
    doc.text(data.branchName, textX, ny);
    ny += 12;
  }
  if (data.address) {
    const addressLines = doc.splitTextToSize(data.address, 230) as string[];
    doc.text(addressLines, textX, ny);
    ny += addressLines.length * 11;
  }
  if (data.phone) {
    doc.text(`Phone: ${data.phone}`, textX, ny);
    ny += 11;
  }

  doc.setFont("helvetica", "bold");
  doc.setFontSize(24);
  setText(ACCENT);
  doc.text("INVOICE", rightX, headerTop + 16, { align: "right" });

  let ry = headerTop + 36;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  setText(MUTED);
  const rightMeta = [
    `Invoice No: ${data.orderNo}`,
    data.dateTime ? `Date: ${data.dateTime}` : null,
    data.tableNo ? `Table: ${data.tableNo}` : null,
  ].filter((line): line is string => Boolean(line));
  rightMeta.forEach((line) => {
    doc.text(line, rightX, ry, { align: "right" });
    ry += 12;
  });

  let y = Math.max(ny, ry, logoBottom) + 16;
  setDraw(ACCENT);
  doc.setLineWidth(1.5);
  doc.line(marginX, y, rightX, y);
  y += 24;

  // ---- Meta strip
  const boxH = 54;
  setFill(LIGHT);
  doc.roundedRect(marginX, y, contentW, boxH, 8, 8, "F");
  const cells: Array<{ label: string; value: string }> = [
    { label: "ORDER NO", value: data.orderNo },
  ];
  if (data.dateTime) cells.push({ label: "DATE", value: data.dateTime });
  if (data.tableNo) cells.push({ label: "TABLE", value: data.tableNo });
  if (data.paymentLabel) cells.push({ label: "PAYMENT", value: data.paymentLabel });
  const cellW = contentW / cells.length;
  cells.forEach((cell, index) => {
    const cx = marginX + 16 + index * cellW;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    setText(ACCENT);
    doc.text(cell.label, cx, y + 20);
    doc.setFontSize(10);
    setText(INK);
    const value = (doc.splitTextToSize(cell.value, cellW - 24) as string[])[0] ?? "";
    doc.text(value, cx, y + 38);
  });
  y += boxH + 26;

  // ---- Items table
  const colHash = marginX + 12;
  const colItem = marginX + 40;
  const colQty = rightX - 250;
  const colUnit = rightX - 120;
  const colAmt = rightX - 12;
  const itemWrapWidth = colQty - colItem - 14;

  // Totals rows — also used to reserve space so the table never overlaps them.
  const totalRows: Array<{ label: string; value: string; strong?: boolean }> = [];
  if (data.subTotal != null) {
    totalRows.push({ label: "Sub Total", value: formatAED(data.subTotal) });
  }
  if (data.discount && data.discount !== 0) {
    totalRows.push({ label: "Discount", value: `- ${formatAED(Math.abs(data.discount))}` });
  }
  if (data.tax && data.tax !== 0) {
    totalRows.push({ label: "Tax / VAT", value: formatAED(data.tax) });
  }
  if (data.serviceCharge && data.serviceCharge !== 0) {
    totalRows.push({ label: "Service Charge", value: formatAED(data.serviceCharge) });
  }
  totalRows.push({ label: "Grand Total", value: formatAED(data.total ?? 0), strong: true });
  const totalsHeight = (totalRows.length - 1) * 17 + 24 + 18;

  const bottomLimit = Math.max(200, bandY - 20 - totalsHeight);

  const drawTableHeader = (headerY: number) => {
    setFill(ACCENT);
    doc.roundedRect(marginX, headerY, contentW, 24, 5, 5, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(255, 255, 255);
    doc.text("#", colHash, headerY + 16);
    doc.text("ITEM", colItem, headerY + 16);
    doc.text("QTY", colQty, headerY + 16, { align: "right" });
    doc.text("UNIT PRICE", colUnit, headerY + 16, { align: "right" });
    doc.text("AMOUNT", colAmt, headerY + 16, { align: "right" });
    return headerY + 24;
  };

  y = drawTableHeader(y);

  data.items.forEach((item, index) => {
    const nameLines = doc.splitTextToSize(item.name, itemWrapWidth) as string[];
    const rowH = Math.max(24, nameLines.length * 12 + 12);
    if (y + rowH > bottomLimit) {
      doc.addPage();
      y = 50;
      y = drawTableHeader(y);
    }
    if (index % 2 === 1) {
      setFill(LIGHT);
      doc.rect(marginX, y, contentW, rowH, "F");
    }
    const midY = y + rowH / 2 + 3;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.5);
    setText(INK);
    doc.text(String(index + 1), colHash, midY);
    doc.text(nameLines, colItem, y + 16);
    doc.text(String(item.quantity), colQty, midY, { align: "right" });
    if (item.unitPrice != null) {
      doc.text(formatAED(item.unitPrice), colUnit, midY, { align: "right" });
    }
    doc.setFont("helvetica", "bold");
    doc.text(formatAED(item.amount), colAmt, midY, { align: "right" });

    setDraw(LINE);
    doc.setLineWidth(0.5);
    doc.line(marginX, y + rowH, rightX, y + rowH);
    y += rowH;
  });

  y += 22;

  // ---- Totals (right aligned) + PAID stamp (left)
  // If the totals would spill past the footer band, continue on a fresh page.
  if (y + totalsHeight > bandY - 18) {
    doc.addPage();
    y = 56;
  }

  const totalsLabelX = rightX - 210;
  let ty = y + 4;
  totalRows.forEach((row) => {
    if (row.strong) {
      setDraw(LINE);
      doc.setLineWidth(1);
      doc.line(totalsLabelX, ty - 10, rightX, ty - 10);
      ty += 6;
    }
    doc.setFont("helvetica", row.strong ? "bold" : "normal");
    doc.setFontSize(row.strong ? 13 : 9.5);
    setText(row.strong ? ACCENT : INK);
    doc.text(row.label, totalsLabelX, ty);
    doc.text(row.value, rightX, ty, { align: "right" });
    ty += row.strong ? 24 : 17;
  });

  if (data.paid !== false) {
    setFill(GREEN);
    doc.roundedRect(marginX, y + 2, 66, 24, 12, 12, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);
    doc.setTextColor(255, 255, 255);
    doc.text("PAID", marginX + 33, y + 18, { align: "center" });
  }

  // ---- Footer band (full width)
  setFill(LIGHT);
  doc.rect(0, bandY, pageWidth, bandH, "F");
  setFill(ACCENT);
  doc.rect(0, bandY, pageWidth, 3, "F");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  setText(ACCENT);
  doc.text(data.restaurantName, pageWidth / 2, bandY + 24, { align: "center" });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  setText(MUTED);
  doc.text("Thank you for dining with us!", pageWidth / 2, bandY + 39, { align: "center" });
  doc.setFontSize(7.5);
  doc.text(
    [data.phone ? `Phone: ${data.phone}` : null, "This is a computer generated invoice."]
      .filter(Boolean)
      .join("  ·  "),
    pageWidth / 2,
    bandY + 51,
    { align: "center" }
  );

  // ---- Open in a new tab; fall back to a direct download if blocked.
  const fileName = `Invoice-${(data.orderNo || "order").replace(/[^\w-]+/g, "_")}.pdf`;
  const blobUrl = doc.output("bloburl") as unknown as string;
  const opened = window.open(blobUrl, "_blank");
  if (opened) {
    window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
  } else {
    doc.save(fileName);
  }
}
