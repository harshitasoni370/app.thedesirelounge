import { apiClient } from "@/api/axiosClient";

export interface PrivateExperienceOption {
  id: string;
  name: string;
}

export interface PrivateExperienceOptions {
  locationTypes: PrivateExperienceOption[];
  services: PrivateExperienceOption[];
  budgets: PrivateExperienceOption[];
  contactMethods: PrivateExperienceOption[];
}

export interface SubmitPrivateExperienceBooking {
  companyId: string;
  branchId: string;
  name: string;
  countryCode: string;
  mobile: string;
  email: string;
  eventTypes: string[];
  locationTypeId: string;
  address: string;
  mapsUrl: string;
  eventDate: string;
  startTime: string;
  endTime: string | null;
  guestCount: number;
  services: string[];
  budgetId: string | null;
  packageName: string;
  requirements: string;
  contactMethodId: string;
  termsAccepted: true;
}

export interface SubmitPrivateExperienceResult {
  reference: string | null;
  message: string | null;
}

const OPTION_TYPES = {
  locationTypes: "PE_LOCATION_TYPE",
  services: "PE_SERVICE",
  budgets: "PE_BUDGET",
  contactMethods: "PE_CONTACT_METHOD",
} as const;

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function getValue(record: Record<string, unknown>, ...keys: string[]): unknown {
  const wanted = new Set(keys.map((key) => key.toLowerCase()));
  const key = Object.keys(record).find((candidate) => wanted.has(candidate.toLowerCase()));
  return key ? record[key] : undefined;
}

function getString(record: Record<string, unknown>, ...keys: string[]): string {
  const value = getValue(record, ...keys);
  return typeof value === "string" || typeof value === "number" ? String(value).trim() : "";
}

function getApiMessage(payload: unknown, depth = 0): string | null {
  if (depth > 5 || payload == null) return null;
  if (typeof payload === "string") return payload.trim() || null;
  if (Array.isArray(payload)) {
    for (const item of payload) {
      const message = getApiMessage(item, depth + 1);
      if (message) return message;
    }
    return null;
  }
  const record = asRecord(payload);
  if (!record) return null;
  for (const key of ["message", "error", "title", "detail", "errors", "data", "result"]) {
    const message = getApiMessage(getValue(record, key), depth + 1);
    if (message) return message;
  }
  return null;
}

function assertApiSuccess(payload: unknown): void {
  const record = asRecord(payload);
  if (!record) return;
  const failed = ["success", "isSuccess", "status"].some((key) => {
    const value = getValue(record, key);
    return value === false ||
      (typeof value === "string" && ["false", "error", "failed"].includes(value.trim().toLowerCase()));
  });
  if (failed) throw new Error(getApiMessage(payload) || "The booking request was not accepted.");
}

function findOptionRecords(payload: unknown, depth = 0): Record<string, unknown>[] | null {
  if (depth > 5) return null;
  if (Array.isArray(payload)) {
    const records = payload.map(asRecord).filter((record): record is Record<string, unknown> => record !== null);
    return records.length === payload.length ? records : null;
  }
  const record = asRecord(payload);
  if (!record) return null;
  for (const key of ["data", "result", "items", "options", "records", "list"]) {
    const nested = getValue(record, key);
    if (nested == null) continue;
    const found = findOptionRecords(nested, depth + 1);
    if (found) return found;
  }
  return null;
}

async function fetchOptionList(
  type: string,
  branchId: string,
  signal: AbortSignal,
): Promise<PrivateExperienceOption[]> {
  const response = await apiClient.get("/Dropdown/DropPublicDownMaster", {
    params: { type, branchId },
    signal,
  });
  assertApiSuccess(response.data);
  const records = findOptionRecords(response.data);
  const optionGroup = type.replace(/_/g, " ").toLowerCase();
  if (!records) throw new Error(`The ${optionGroup} list has an unexpected response.`);
  const options = records.map((record) => ({
    id: getString(record, "id", "value", "optionId"),
    name: getString(record, "name", "label", "displayName"),
  })).filter((option) => option.id && option.name);
  if (options.length === 0) throw new Error(`No ${optionGroup} options are configured for this branch.`);
  return options;
}

export async function fetchPrivateExperienceOptions(
  branchId: string,
  signal: AbortSignal,
): Promise<PrivateExperienceOptions> {
  if (!branchId) throw new Error("Restaurant branch details are not available.");
  const [locationTypes, services, budgets, contactMethods] = await Promise.all([
    fetchOptionList(OPTION_TYPES.locationTypes, branchId, signal),
    fetchOptionList(OPTION_TYPES.services, branchId, signal),
    fetchOptionList(OPTION_TYPES.budgets, branchId, signal),
    fetchOptionList(OPTION_TYPES.contactMethods, branchId, signal),
  ]);
  return { locationTypes, services, budgets, contactMethods };
}

function findEnquiryReference(payload: unknown, depth = 0): string | null {
  if (depth > 5) return null;
  if (Array.isArray(payload)) {
    for (const item of payload) {
      const reference = findEnquiryReference(item, depth + 1);
      if (reference) return reference;
    }
    return null;
  }
  const record = asRecord(payload);
  if (!record) return null;
  const reference = getString(
    record,
    "bookingReference",
    "bookingCode",
    "bookingNo",
    "bookingNumber",
    "enquiryReference",
    "enquiryCode",
    "enquiryNo",
    "enquiryNumber",
    "referenceNo",
    "referenceNumber",
    "referenceId",
    "enquiryId",
    "bookingId",
  );
  if (reference) return reference;
  for (const key of ["data", "result", "enquiry", "booking"]) {
    const nested = getValue(record, key);
    const nestedReference = findEnquiryReference(nested, depth + 1);
    if (nestedReference) return nestedReference;
  }
  return null;
}

export async function submitPrivateExperienceBooking(
  payload: SubmitPrivateExperienceBooking,
): Promise<SubmitPrivateExperienceResult> {
  const response = await apiClient.post("/Booking/Submit", payload);
  assertApiSuccess(response.data);
  return {
    reference: findEnquiryReference(response.data),
    message: getApiMessage(response.data),
  };
}

export function getPrivateExperienceErrorMessage(error: unknown): string {
  const record = asRecord(error);
  const response = asRecord(record?.response);
  const apiMessage = getApiMessage(response?.data);
  if (apiMessage) return apiMessage;
  return error instanceof Error
    ? error.message
    : "Could not submit your booking request. Please try again.";
}
