import { apiClient } from "./axiosClient";
import { assertApiSuccess } from "./normalize";
import type {
  CustomerRecord,
  GetCustomerByMobileRequest,
} from "@/types/api.types";

export async function createGuest(params: {
  companyId: string;
  deviceId: string;
}): Promise<string> {
  const res = await apiClient.post("/customer/guest", params);
  assertApiSuccess(res.data);

  const findCustomerId = (payload: unknown, depth = 0): string | null => {
    if (depth > 5 || payload == null) return null;
    if (Array.isArray(payload)) {
      for (const item of payload) {
        const customerId = findCustomerId(item, depth + 1);
        if (customerId) return customerId;
      }
      return null;
    }
    if (typeof payload !== "object") return null;

    const record = payload as Record<string, unknown>;
    for (const key of ["customerId", "uidCustomerId"]) {
      const actualKey = Object.keys(record).find((candidate) => candidate.toLowerCase() === key.toLowerCase());
      const value = actualKey ? record[actualKey] : undefined;
      if (typeof value === "string" && value.trim()) return value.trim();
    }
    for (const key of ["data", "result", "customer"]) {
      const actualKey = Object.keys(record).find((candidate) => candidate.toLowerCase() === key.toLowerCase());
      const customerId = findCustomerId(actualKey ? record[actualKey] : undefined, depth + 1);
      if (customerId) return customerId;
    }
    const idKey = Object.keys(record).find((candidate) => candidate.toLowerCase() === "id");
    const id = idKey ? record[idKey] : undefined;
    return typeof id === "string" && id.trim() ? id.trim() : null;
  };

  const customerId = findCustomerId(res.data);
  if (!customerId) {
    throw new Error("The guest API did not return a customer ID.");
  }
  return customerId;
}

function normalizeDob(
  raw: string | null | undefined
): string | undefined {
  if (!raw) return undefined;

  const s = String(raw).trim();

  const m = s.match(/^(\d{4}-\d{2}-\d{2})/);

  return m ? m[1] : s.split(" ")[0] || undefined;
}

export interface CustomerLookupResult {
  isReturning: boolean;
  customerId?: string | null;
  firstName: string;
  lastName: string;
  countryCode?: string | null;
  mobile?: string | null;
  dob?: string;
  guestCount?: number;
}

export function getCustomerLookupErrorMessage(error: unknown): string {
  if (typeof error === "object" && error !== null && "response" in error) {
    const response = (error as { response?: { data?: unknown } }).response;
    if (typeof response?.data === "object" && response.data !== null) {
      const data = response.data as Record<string, unknown>;
      for (const key of ["message", "Message", "error", "title"]) {
        const message = data[key];
        if (typeof message === "string" && message.trim()) return message.trim();
      }
    }
  }

  return "Could not verify this number. Please try again.";
}

/**
 * POST /Customer/getcustomerbymobile
 *
 * Looks up a returning guest by mobile number so Cart/order can be
 * called with their real name instead of a placeholder.
 *
 * Used by the "Returning Guest" tab on the checkout page.
 */
export async function getCustomerByMobile(params: {
  countryCode: string;
  mobile: string;
  companyId: string;
}): Promise<CustomerLookupResult | null> {
  const payload: GetCustomerByMobileRequest = {
    CountryCode: params.countryCode,
    mobile: params.mobile,
    companyId: params.companyId,
  };

  const res = await apiClient.post(
    "/Customer/getcustomerbymobile",
    payload
  );

  const raw = res.data as Record<string, unknown> | null;

  if (!raw) {
    return null;
  }

  if (raw.status === false) {
    return null;
  }

  const record = (raw.data ?? raw) as
    | CustomerRecord
    | null
    | undefined;

  if (
    !record ||
    typeof record !== "object" ||
    Object.keys(record).length === 0
  ) {
    return null;
  }

  const fullName = String(
    record.firstName ??
      record.name ??
      record.fullName ??
      ""
  ).trim();

  const [guessedFirst, ...guessedRest] = fullName
    .split(/\s+/)
    .filter(Boolean);

  // IMPORTANT:
  // Declare anyRecord BEFORE using it.
  const anyRecord = record as Record<string, unknown>;

  return {
    // This API is specifically used for returning-customer lookup.
    isReturning: true,

    customerId:
      typeof anyRecord.customerId === "string"
        ? anyRecord.customerId
        : typeof anyRecord.uidCustomerId === "string"
          ? anyRecord.uidCustomerId
          : typeof anyRecord.id === "string"
            ? anyRecord.id
            : null,

    firstName: String(
      record.firstName ??
        guessedFirst ??
        "Guest"
    ),

    lastName: String(
      record.lastName ??
        guessedRest.join(" ") ??
        ""
    ),

    countryCode:
      typeof anyRecord.countryCode === "string"
        ? anyRecord.countryCode
        : null,

    mobile:
      typeof anyRecord.mobile === "string"
        ? anyRecord.mobile
        : null,

    dob: normalizeDob(
      record.dob
        ? String(record.dob)
        : undefined
    ),

    guestCount: record.guestCount
      ? Number(record.guestCount)
      : undefined,
  };
}