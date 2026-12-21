import { fetchPublicMasterLookup } from "@/api/publicMasterLookup.api";
import type { OrderType } from "@/types/cart.types";

export interface OrderTypeOption {
  id: string;
  name: string;
  value: OrderType;
}

function getApiMessage(payload: unknown, depth = 0): string | null {
  if (depth > 4 || payload == null) return null;
  if (typeof payload === "string") {
    const message = payload.trim();
    return message && !message.startsWith("<") ? message : null;
  }
  if (Array.isArray(payload)) {
    for (const item of payload) {
      const message = getApiMessage(item, depth + 1);
      if (message) return message;
    }
    return null;
  }
  if (typeof payload !== "object") return null;

  const record = payload as Record<string, unknown>;
  for (const key of ["message", "error", "title", "detail", "errors", "data", "result"]) {
    const message = getApiMessage(record[key], depth + 1);
    if (message) return message;
  }
  return null;
}

export function getOrderTypesErrorMessage(error: unknown): string {
  if (typeof error === "object" && error !== null && "response" in error) {
    const response = (error as { response?: { status?: number; data?: unknown } }).response;
    const apiMessage = getApiMessage(response?.data);
    if (apiMessage) return apiMessage;
    if (response?.status === 404) {
      return "The order types endpoint was not found (404). Please verify the API route for this environment.";
    }
    if (response?.status === 401 || response?.status === 403) {
      return "This restaurant is not authorized to load order types.";
    }
    if (response?.status === 500) {
      return "The server could not load order types. Please try again later.";
    }
  }

  if (error instanceof Error && error.message.trim()) {
    if (/timeout|network|failed to fetch/i.test(error.message)) {
      return "Could not connect to the order types service. Check your connection and try again.";
    }
    if (!/^request failed with status code \d+$/i.test(error.message.trim())) {
      return error.message.trim();
    }
  }
  return "Could not load order types. Please try again.";
}

function getOrderTypeValue(name: string): OrderType | null {
  switch (name.toLowerCase().replace(/[^a-z]/g, "")) {
    case "dinein":
    case "dine":
      return "dine-in";
    case "takeaway":
    case "takeout":
    case "pickup":
      return "takeaway";
    case "homedelivery":
    case "delivery":
      return "home-delivery";
    default:
      return null;
  }
}

export async function fetchOrderTypes(companyId: string, branchId: string): Promise<OrderTypeOption[]> {
  const records = await fetchPublicMasterLookup("ORDER_TYPE", companyId, branchId);
  return records
    .map(({ id, name }) => {
      const value = getOrderTypeValue(name);
      return id && name && value ? { id, name, value } : null;
    })
    .filter((option): option is OrderTypeOption => option !== null);
}
