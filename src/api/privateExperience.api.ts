import { apiClient } from "@/api/axiosClient";
import {
  fetchPublicMasterLookup,
  type PublicMasterCategory,
} from "@/api/publicMasterLookup.api";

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

export interface EventTypeOption {
  id: string;
  name: string;
}
export interface BudgetOption {
  id: string;
  packageName: string;
  budgetLabel: string;
  budget: number;
}
export interface SubmitPrivateExperienceBooking {
  companyId: string;
  branchId: string;
  eventTypeId: string;
  customerName: string;
  countryCode: string;
  mobile: string;
  email: string;
  locationTypeId: string;
  eventAddress: string;
  googleMapsUrl: string | null;
  eventDate: string;
  startTime: string;
  endTime: string | null;
  guestCount: number;
  serviceIds: string[];
  budgetId: string | null;
  additionalRequirements: string;
  contactMethodId: string;
  termsAccepted: true;
}

export interface SubmitPrivateExperienceResult {
  enquiryNo: string | null;
  message: string | null;
}

const OPTION_TYPES: Record<keyof PrivateExperienceOptions, PublicMasterCategory> = {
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

async function fetchOptionList(
  type: PublicMasterCategory,
  companyId: string,
  branchId: string,
  signal: AbortSignal,
): Promise<PrivateExperienceOption[]> {
  const options = await fetchPublicMasterLookup(type, companyId, branchId, signal);
  const optionGroup = type.replace(/_/g, " ").toLowerCase();
  if (options.length === 0) throw new Error(`No ${optionGroup} options are configured for this branch.`);
  return options;
}

export async function fetchPrivateExperienceOptions(
  companyId: string,
  branchId: string,
  signal: AbortSignal,
): Promise<PrivateExperienceOptions> {
  if (!companyId || !branchId) throw new Error("Restaurant company and branch details are not available.");
  const [locationTypes, services, budgets, contactMethods] = await Promise.all([
    fetchOptionList(OPTION_TYPES.locationTypes, companyId, branchId, signal),
    fetchOptionList(OPTION_TYPES.services, companyId, branchId, signal),
    fetchOptionList(OPTION_TYPES.budgets, companyId, branchId, signal),
    fetchOptionList(OPTION_TYPES.contactMethods, companyId, branchId, signal),
  ]);
  return { locationTypes, services, budgets, contactMethods };
}

function findEnquiryNo(payload: unknown, depth = 0): string | null {
  if (depth > 5) return null;
  if (Array.isArray(payload)) {
    for (const item of payload) {
      const enquiryNo = findEnquiryNo(item, depth + 1);
      if (enquiryNo) return enquiryNo;
    }
    return null;
  }
  const record = asRecord(payload);
  if (!record) return null;
  const enquiryNo = getString(record, "enquiryNo");
  if (enquiryNo) return enquiryNo;

  const reference = getString(
    record,
    "bookingReference",
    "bookingCode",
    "bookingNo",
    "bookingNumber",
    "enquiryReference",
    "enquiryCode",
    "enquiryNumber",
    "referenceNo",
    "referenceNumber",
  );
  if (reference) return reference;
  for (const key of [
    "data",
    "result",
    "enquiry",
    "booking",
    "privateExperienceEnquiry",
    "privateExperienceBooking",
  ]) {
    const nested = getValue(record, key);
    const nestedReference = findEnquiryNo(nested, depth + 1);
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
    enquiryNo: findEnquiryNo(response.data),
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
