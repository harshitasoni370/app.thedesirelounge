import { apiClient } from "@/api/axiosClient";
import { assertApiSuccess } from "@/api/normalize";
import { URLS } from "@/config/urls";

const CATEGORY_IDS = {
  ACCOUNT_TYPE: "befac674-d36d-4969-b475-22cab4338f9f",
  ADDRESS_LABEL: "ba2fb585-96b5-4dc9-b55f-e476ac4bf139",
  BANK_CODE: "7da651c5-d830-4ca6-bbcc-62a9a2fa5ab9",
  CURRENCY: "52c64968-4a18-40be-8706-677e77086e95",
  EMP_COUNT: "3277ab07-0b72-4a64-a578-d24a75aaebeb",
  GAME_CATEGORY: "957b576a-d889-4b3c-8bfe-b1c12bdcdd28",
  ORDER_TYPE: "4d24af9c-7a41-4814-9a36-a61656b43c0a",
  PAYMENT_TERM: "62b40f84-d0f5-4f2f-9adb-8854b23fd429",
  PE_BUDGET: "113cf182-06e8-4fb6-8631-017e56a37ef6",
  PE_CONTACT_METHOD: "93f835d6-7233-445f-ac81-e9b47e53ff21",
  PE_LOCATION_TYPE: "18514a6a-a8e7-4f8e-81e2-43a61aadc128",
  PE_SERVICE: "90349db8-36db-451d-b6e4-c3c28ccee2db",
  PE_STATUS: "4d3bd8eb-5c26-45b1-8e96-99d5e394bba3",
  SALUTATION: "49837d21-5a4d-4934-a983-aff70614f1cd",
  TAX_TYPE: "6baef57a-ac59-40cd-8344-35b0e1385e0d",
  VENDOR_LANGUAGE: "63d8be5e-d802-4b09-aba8-2f50b2e02a6b",
} as const;

export type PublicMasterCategory = keyof typeof CATEGORY_IDS;

export interface PublicMasterOption {
  id: string;
  name: string;
}

type ApiRecord = Record<string, unknown>;

function asRecord(value: unknown): ApiRecord | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as ApiRecord)
    : null;
}

function getValue(record: ApiRecord, ...keys: string[]): unknown {
  const wanted = new Set(keys.map((key) => key.toLowerCase()));
  const key = Object.keys(record).find((candidate) =>
    wanted.has(candidate.toLowerCase()),
  );
  return key ? record[key] : undefined;
}

function getString(record: ApiRecord, ...keys: string[]): string {
  const value = getValue(record, ...keys);
  return typeof value === "string" || typeof value === "number"
    ? String(value).trim()
    : "";
}

function findRecords(payload: unknown, depth = 0): ApiRecord[] {
  if (depth > 5) return [];
  if (Array.isArray(payload)) {
    return payload
      .map(asRecord)
      .filter((record): record is ApiRecord => record !== null);
  }

  const record = asRecord(payload);
  if (!record) return [];
  if (getString(record, "id") && getString(record, "name")) return [record];

  for (const key of ["data", "result", "items", "options", "records", "list"]) {
    const nested = getValue(record, key);
    if (nested == null) continue;
    const records = findRecords(nested, depth + 1);
    if (records.length) return records;
  }
  return [];
}

export async function fetchPublicMasterLookup(
  category: PublicMasterCategory,
  companyId: string,
  branchId: string,
  signal?: AbortSignal,
): Promise<PublicMasterOption[]> {
  if (!companyId || !branchId) {
    throw new Error("Restaurant company and branch details are not available.");
  }

  const response = await apiClient.get("/Dropdown/GetPublicMasterLookup", {
    params: {
      categoryId: CATEGORY_IDS[category],
      companyId,
      branchId,
    },
    signal,
  });
  assertApiSuccess(response.data);

  return findRecords(response.data)
    .map((record) => ({
      id: getString(record, "id"),
      name: getString(record, "name"),
      status: getString(record, "status"),
    }))
    .filter(
      (option) =>
        option.id &&
        option.name &&
        (!option.status || option.status.toLowerCase() === "active"),
    )
    .map(({ id, name }) => ({ id, name }));
}

export async function fetchDropdown(
  type: string,
  branchId: string,
): Promise<PublicMasterOption[]> {
  if (!type || !branchId) {
    throw new Error("Restaurant company and branch details are not available.");
  }

  const response = await apiClient.get(URLS.api.commonDropdown, {
    params: {
      type,
      branchId,
    },
  });
  assertApiSuccess(response.data);

  return findRecords(response.data)
    .map((record) => ({
      id: getString(record, "id"),
      name: getString(record, "name"),
      status: getString(record, "status"),
    }))
    .filter(
      (option) =>
        option.id &&
        option.name &&
        (!option.status || option.status.toLowerCase() === "active"),
    )
    .map(({ id, name }) => ({ id, name }));
}

export async function fetchBudgetDropdown(
  bookingEventType: string,
  branchId: string,
): Promise<PublicMasterOption[]> {
  if (!bookingEventType || !branchId) {
    throw new Error("Restaurant company and branch details are not available.");
  }

  const response = await apiClient.get(URLS.api.fetchBudget, {
    params: {
      bookingEventType,
      branchId,
    },
  });
  const result = response.data?.data;
  assertApiSuccess(result);
  return result;
}
