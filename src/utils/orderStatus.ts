export type ItemStatus = "accepted" | "rejected" | "unavailable" | "pending";

export const ITEM_STATUS_LABELS: Record<ItemStatus, string> = {
  accepted: "Accepted",
  rejected: "Rejected",
  unavailable: "Not available",
  pending: "Pending",
};

/** Reads the item status from a raw API item. Returns null when the API sends none. */
export function readItemStatus(item: object): ItemStatus | null {
  const record = Object.fromEntries(
    Object.entries(item).map(([key, value]) => [key.toLowerCase(), value])
  );
  if (record.isrejected === true) return "rejected";

  const raw = record.itemstatus ?? record.orderitemstatus ?? record.itemstatusname ?? record.status;
  if (typeof raw !== "string") return null;
  const value = raw.toUpperCase();
  if (value.includes("REJECT") || value.includes("CANCEL")) return "rejected";
  if (value.includes("UNAVAILABLE") || value.includes("NOT")) return "unavailable";
  if (value.includes("PEND") || value.includes("PLACED")) return "pending";
  if (["ACCEPT", "PREPAR", "READY", "SERVED", "DELIVERED"].some((s) => value.includes(s))) return "accepted";
  return null;
}

export function isExcludedItem(status?: ItemStatus | null): boolean {
  return status === "rejected" || status === "unavailable";
}

export function isBillSettled(orderStatus?: string | null): boolean {
  const value = (orderStatus || "").toUpperCase().replace(/[^A-Z]/g, "");
  return value === "BILLSETTLED" || value === "SETTLED";
}