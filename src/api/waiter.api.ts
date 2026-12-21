import { apiClient } from "@/api/axiosClient";
import { URLS } from "@/config/urls";

export interface WaiterRequestType {
  id: string;
  name: string;
  description: string;
  displayOrder: number;
}

const REQUEST_TYPE_HINTS: Record<string, string> = {
  "call waiter": "A waiter is ready to assist",
  "call manager": "Speak with the restaurant manager",
  "request power bank": "Borrow a power bank",
  "power bank": "Borrow a power bank",
  "request mobile charger": "Request a compatible charger",
  "mobile charger": "Request a compatible charger",
  "request drinking water": "Fresh drinking water",
  "drinking water": "Fresh drinking water",
  "request tissues / napkins": "Napkins or tissues",
  "tissues / napkins": "Napkins or tissues",
  "request extra cutlery": "Additional cutlery",
  "extra cutlery": "Additional cutlery",
  "clean table": "Cleaning or ashtray assistance",
  "ac adjustment": "Adjust air conditioning",
  "wifi assistance": "Wi-Fi connection help",
  "wi-fi assistance": "Wi-Fi connection help",
  "request bill": "Ready to receive the bill",
  "takeaways": "Pickup and takeaway assistance",
  "takeaway": "Pickup and takeaway assistance",
  "home deliveries": "Delivery assistance",
  "home delivery": "Delivery assistance",
  "other request": "Tell us below",
  other: "Tell us below",
};

interface WaiterRequestTypeApiRecord {
  requestTypeId?: string;
  RequestTypeId?: string;
  id?: string;
  Id?: string;
  requestType?: string;
  RequestType?: string;
  name?: string;
  Name?: string;
  description?: string;
  Description?: string;
  displayOrder?: number;
  DisplayOrder?: number;
}

function getApiMessage(payload: unknown, depth = 0): string {
  if (depth > 5 || !payload || typeof payload !== "object") return "";
  const record = payload as Record<string, unknown>;
  const message = record.message ?? record.Message ?? record.error ?? record.Error;
  if (typeof message === "string" && message.trim()) return message;
  for (const key of ["data", "Data", "result", "Result"]) {
    const nestedMessage = getApiMessage(record[key], depth + 1);
    if (nestedMessage) return nestedMessage;
  }
  return "";
}

function unwrapRequestTypes(payload: unknown, depth = 0): WaiterRequestTypeApiRecord[] {
  if (depth > 5 || payload == null) return [];
  if (Array.isArray(payload)) {
    return payload.filter(
      (item): item is WaiterRequestTypeApiRecord =>
        Boolean(item) && typeof item === "object" && !Array.isArray(item),
    );
  }
  if (typeof payload !== "object") return [];

  const record = payload as Record<string, unknown>;
  for (const key of ["data", "Data", "items", "Items", "requestTypes", "RequestTypes", "types", "Types", "result", "Result", "records", "Records"]) {
    if (record[key] == null) continue;
    const requestTypes = unwrapRequestTypes(record[key], depth + 1);
    if (requestTypes.length > 0) return requestTypes;
  }
  return [];
}

function assertWaiterApiSuccess(payload: unknown): void {
  const queue: unknown[] = [payload];
  const visited = new Set<object>();
  while (queue.length) {
    const current = queue.shift();
    if (!current || typeof current !== "object" || visited.has(current)) continue;
    visited.add(current);
    const record = current as Record<string, unknown>;
    const failed = [record.success, record.Success, record.status, record.Status].some(
      (value) => value === false || (typeof value === "string" && value.trim().toLowerCase() === "false"),
    );
    if (failed) {
      throw new Error(getApiMessage(payload) || "The waiter request could not be completed.");
    }
    for (const key of ["data", "Data", "result", "Result"]) {
      if (record[key] && typeof record[key] === "object") queue.push(record[key]);
    }
  }
}

export async function fetchWaiterTypes(
  companyId: string,
  branchId: string,
  signal?: AbortSignal
): Promise<WaiterRequestType[]> {
  const response = await apiClient.get("/Waiter/Types", {
    baseURL: import.meta.env.DEV ? "/waiter-api" : URLS.api.waiterBase,
    params: { company: companyId, branchId },
    signal,
  });
  assertWaiterApiSuccess(response.data);

  return unwrapRequestTypes(response.data)
    .map((item) => {
      const name = String(item.requestType ?? item.RequestType ?? item.name ?? item.Name ?? "");
      return {
        id: String(item.requestTypeId ?? item.RequestTypeId ?? item.id ?? item.Id ?? ""),
        name,
        description:
          String(item.description ?? item.Description ?? "") ||
          REQUEST_TYPE_HINTS[name.trim().toLowerCase()] ||
          "",
        displayOrder: Number(item.displayOrder ?? item.DisplayOrder ?? 0),
      };
    })
    .filter((item) => item.id && item.name)
    .sort((left, right) => left.displayOrder - right.displayOrder);
}

export interface CreateWaiterRequestPayload {
  companyId: string;
  branchId: string;
  tableId: string;
  requestTypeIds: string[];
  note: string;
}

export async function createWaiterRequest(payload: CreateWaiterRequestPayload): Promise<unknown> {
  const response = await apiClient.post("/Waiter/Create", payload, {
    baseURL: import.meta.env.DEV ? "/waiter-api" : URLS.api.waiterBase,
  });
  assertWaiterApiSuccess(response.data);
  return response.data;
}
