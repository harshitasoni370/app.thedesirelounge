import { URLS } from "@/config/urls";
import { formatAED } from "@/utils/format";
import { normalizeCustomerName } from "@/utils/customerName";
import type { CartItem } from "@/types/cart.types";

/**
 * Restaurant ke WhatsApp number par ek pre-filled deep link open karta hai.
 *
 * NOTE: Koi backend "send WhatsApp message" API is repo/collection me nahi
 * hai (sirf checkDevice/order/reservation APIs hain), isliye ye function
 * `wa.me` deep link approach use karta hai — jo already `URLS.contact`
 * config me define hai. Order ya reservation confirm hote hi ye ek naya tab
 * kholta hai jisme WhatsApp chat pre-filled message ke saath open ho jaati
 * hai. Agar future me koi dedicated WhatsApp-send API mile to is function ke
 * andar hi replace kiya ja sakta hai — baaki app is function ko as-is call
 * karta rahega.
 */
export function notifyWhatsApp(
  message: string,
  phone?: string | null,
  countryCode?: string | null,
): void {
  try {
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
    window.open(url, "_blank", "noopener,noreferrer");
  } catch {
    // Popup blocked ya window unavailable (e.g. SSR) — silently ignore,
    // is se order/reservation flow fail nahi hona chahiye.
  }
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
    `When: ${params.orderDateTime}`,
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
  enquiryId?: string | null;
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
  additionalRequirements?: string;
}): string {
  const lines = [
    `New Private Experience Enquiry — ${params.restaurantName || "The Desire Lounge"}`,
    params.enquiryId ? `Enquiry ID: ${params.enquiryId}` : null,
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
