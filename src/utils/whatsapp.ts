import { URLS } from "@/config/urls";
import { formatAED, formatTimeInZone } from "@/utils/format";
import { normalizeCustomerName } from "@/utils/customerName";
import type { CartItem } from "@/types/cart.types";

/**
 * Restaurant ke WhatsApp number par ek pre-filled deep link open karta hai.
 *
 * NOTE: Koi backend "send WhatsApp message" API is repo/collection me nahi
 * hai (sirf checkDevice/order/reservation APIs hain), isliye ye function
 * `wa.me` deep link approach use karta hai — jo already `URLS.contact`
 * config me define hai. iPhone/iPad par same tab me navigate karta hai,
 * kyunki Safari async flow ke baad `window.open` ko block kar sakta hai.
 * Baaki browsers par pre-filled WhatsApp chat ek naye tab me khulti hai.
 */
export function notifyWhatsApp(
  message: string,
  phone?: string | null,
  countryCode?: string | null,
): void {
  const phoneDigits = phone?.replace(/\D/g, "");
  const countryDigits = countryCode?.replace(/\D/g, "") || "";
  const number = phoneDigits
    ? phoneDigits.startsWith(countryDigits) && countryDigits
      ? phoneDigits
      : `${countryDigits}${phoneDigits}`
    : null;
  const url = number
    ? `https://wa.me/${number}?text=${encodeURIComponent(message)}`
    : URLS.contact.whatsappBooking(message);

  const isIOS =
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (isIOS) {
    window.setTimeout(() => window.location.assign(url), 0);
    return;
  }

  window.open(url, "_blank", "noopener,noreferrer");
}

export function buildOrderWhatsAppMessage(params: {
  orderNo?: string | null;
  restaurantName?: string;
  guestName: string;
  mobile: string;
  countryCode: string;
  orderType?: "dine-in" | "takeaway" | "home-delivery";
  pickupTime?: string | null;
  table?: string;
  peopleCount?: string;
  email?: string;
  orderDateTime: string;
  /** Restaurant time zone, e.g. "Asia/Dubai". */
  timeZone?: string | null;
  items: CartItem[];
  total: number;
}): string {
  const lines = [
    `New Order — ${params.restaurantName || "The Desire Lounge"}`,
    params.orderNo ? `Order No: ${params.orderNo}` : null,
    `Guest: ${normalizeCustomerName("", "", params.guestName) || params.guestName.trim()}`,
    `Mobile: ${params.countryCode} ${params.mobile}`,
    params.email ? `Email: ${params.email}` : null,
    params.orderType
      ? `Order type: ${params.orderType === "home-delivery" ? "Home delivery" : params.orderType === "takeaway" ? "Takeaway" : "Dine-in"}`
      : null,
    params.orderType === "takeaway" && params.pickupTime
      ? `Pickup time: ${params.pickupTime}`
      : null,
    params.table ? `Table: ${params.table}` : null,
    params.peopleCount ? `Guests: ${params.peopleCount}` : null,
    `When: ${formatTimeInZone(params.orderDateTime, params.timeZone)}`,
    "Items:",
    ...params.items.map((item) => {
      const name = item.variant ? `${item.name} (${item.variant})` : item.name;
      return `${item.qty} x ${name} — ${formatAED(item.price * item.qty)}`;
    }),
    `Total: ${formatAED(params.total)}`,
  ].filter(Boolean);

  return lines.join("\n");
}

export function buildPrivateExperienceWhatsAppMessage(params: {
  enquiryNo?: string | null;
  restaurantName?: string;
  guestName: string;
  mobile: string;
  countryCode: string;
  email?: string;
  eventType?: string;
  packageName?: string;
  eventDate?: string;
  startTime?: string;
  endTime?: string;
  guestCount?: string;
  locationType?: string;
  eventAddress?: string;
  mapsUrl?: string;
  services?: string[];
  budget?: string;
  contactMethod?: string;
  additionalRequirements?: string[];
}): string {
  const lines = [
    `New Private Experience Enquiry — ${params.restaurantName || "The Desire Lounge"}`,
    params.enquiryNo ? `Enquiry No: ${params.enquiryNo}` : null,
    `Guest: ${normalizeCustomerName("", "", params.guestName) || params.guestName.trim()}`,
    `Mobile: ${params.countryCode} ${params.mobile}`,
    params.email ? `Email: ${params.email}` : null,
    params.eventType ? `Event type: ${params.eventType}` : null,
    params.packageName ? `Package: ${params.packageName}` : null,
    params.eventDate ? `Event date: ${params.eventDate}` : null,
    params.startTime
      ? `Event time: ${params.startTime}${params.endTime ? `–${params.endTime}` : ""}`
      : null,
    params.guestCount ? `Guests: ${params.guestCount}` : null,
    params.locationType ? `Location type: ${params.locationType}` : null,
    params.eventAddress ? `Event address: ${params.eventAddress}` : null,
    params.mapsUrl ? `Google Maps: ${params.mapsUrl}` : null,
    params.services?.length ? `Services required: ${params.services.join(", ")}` : null,
    params.budget ? `Estimated budget: ${params.budget}` : null,
    params.contactMethod ? `Preferred contact method: ${params.contactMethod}` : null,
    params.additionalRequirements
      ? `Additional requirements: ${params.additionalRequirements}`
      : null,
  ].filter(Boolean);

  return lines.join("\n");
}

export function buildReservationWhatsAppMessage(params: {
  reservationTitle: string;
  restaurantName?: string;
  guestName: string;
  mobile: string;
  countryCode: string;
  reservationDateTime?: string;
  table?: string;
  peopleCount?: string;
}): string {
  const lines = [
    `New Reservation — ${params.restaurantName || "The Desire Lounge"} — ${params.reservationTitle}`,
    `Guest: ${normalizeCustomerName("", "", params.guestName) || params.guestName.trim()}`,
    `Mobile: ${params.countryCode} ${params.mobile}`,
    params.reservationDateTime
      ? `When: ${params.reservationDateTime}`
      : null,
    params.table ? `Table: ${params.table}` : null,
    params.peopleCount ? `Guests: ${params.peopleCount}` : null,
  ].filter(Boolean);

  return lines.join("\n");
}