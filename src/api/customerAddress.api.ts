import { apiClient } from "@/api/axiosClient";
import type { CustomerAddress } from "@/types/cart.types";

const ADDRESS_LABEL_IDS: Record<CustomerAddress["label"], string> = {
  Home: "2e988f07-d1c7-48f4-8bd3-9b396f2c5ace",
  Office: "81ac3bd6-2107-49f4-885a-9cd751454cf8",
  Other: "0f058a83-0317-4343-a6e0-99428a9de1dc",
};

interface CustomerAddressRequest {
  addressLabelId: string;
  buildingName: string;
  flatOfficeNumber: string;
  street: string;
  area: string;
  emirate: string;
  landmark: string;
  latitude: number | null;
  longitude: number | null;
  googleMapsUrl: string;
  deliveryInstructions: string;
  isDefault: boolean;
}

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

function getNumber(record: Record<string, unknown>, ...keys: string[]): number | null {
  const value = getValue(record, ...keys);
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function getCoordinatesFromMapsUrl(value: string): { latitude: number; longitude: number } | null {
  if (!value) return null;
  try {
    const url = new URL(value, "https://maps.google.com");
    const mapMatch = url.hash.match(/map=\d+\/(-?\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)/);
    const queryMatch = (url.searchParams.get("q") || url.searchParams.get("query") || "")
      .match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/);
    const latitudeValue =
      url.searchParams.get("mlat") ??
      url.searchParams.get("lat") ??
      mapMatch?.[1] ??
      queryMatch?.[1];
    const longitudeValue =
      url.searchParams.get("mlon") ??
      url.searchParams.get("lon") ??
      url.searchParams.get("lng") ??
      mapMatch?.[2] ??
      queryMatch?.[2];
    if (latitudeValue == null || longitudeValue == null) return null;
    const latitude = Number(latitudeValue);
    const longitude = Number(longitudeValue);
    if (
      Number.isFinite(latitude) &&
      Number.isFinite(longitude) &&
      latitude >= -90 &&
      latitude <= 90 &&
      longitude >= -180 &&
      longitude <= 180
    ) return { latitude, longitude };
  } catch {
    return null;
  }
  return null;
}

function getBoolean(record: Record<string, unknown>, ...keys: string[]): boolean {
  const value = getValue(record, ...keys);
  return value === true || value === 1 || (typeof value === "string" && /^(true|1)$/i.test(value));
}

function getAddressRecordId(record: Record<string, unknown>): string {
  const addressId = getString(
    record,
    "addressId",
    "customerAddressId",
    "uidAddressId",
    "uidCustomerAddressId",
  );
  if (addressId) return addressId;

  const genericId = getString(record, "id");
  const hasAddressFields = [
    "addressLabelId",
    "addressLabel",
    "buildingName",
    "flatOfficeNumber",
    "street",
    "area",
    "emirate",
  ].some((key) => getValue(record, key) !== undefined);
  return genericId && hasAddressFields ? genericId : "";
}

function findAddressRecords(payload: unknown, depth = 0): Record<string, unknown>[] | null {
  if (depth > 5) return null;
  if (Array.isArray(payload)) {
    const records = payload.flatMap((item) => findAddressRecords(item, depth + 1) || []);
    return records.length > 0 || payload.length === 0 ? records : null;
  }

  const record = asRecord(payload);
  if (!record) return null;

  for (const key of ["data", "result", "addresses", "addressList", "records", "list"]) {
    const nested = getValue(record, key);
    if (nested === null) continue;
    const found = findAddressRecords(nested, depth + 1);
    if (found) return found;
  }
  if (getAddressRecordId(record)) return [record];
  return null;
}

function getAddressId(payload: unknown, depth = 0): string {
  if (depth > 5) return "";
  if (Array.isArray(payload)) {
    for (const item of payload) {
      const id = getAddressId(item, depth + 1);
      if (id) return id;
    }
    return "";
  }
  const record = asRecord(payload);
  if (!record) return "";
  const explicitAddressId = getString(
    record,
    "addressId",
    "customerAddressId",
    "uidAddressId",
    "uidCustomerAddressId",
  );
  if (explicitAddressId) return explicitAddressId;
  for (const key of ["data", "result", "address"]) {
    const nestedId = getAddressId(getValue(record, key), depth + 1);
    if (nestedId) return nestedId;
  }
  return getAddressRecordId(record);
}

function assertApiSuccess(payload: unknown, depth = 0): void {
  if (depth > 5) return;
  const record = asRecord(payload);
  if (!record) return;
  const failed = [record.success, record.isSuccess, record.status, record.Status]
    .some((value) => value === false || (typeof value === "string" && value.toLowerCase() === "false"));
  if (failed) {
    const message = getString(record, "message", "error", "title");
    throw new Error(message || "The address request was not accepted.");
  }
  for (const key of ["data", "result"]) {
    const nested = getValue(record, key);
    if (nested && !Array.isArray(nested)) assertApiSuccess(nested, depth + 1);
  }
}

function normalizeAddress(record: Record<string, unknown>): CustomerAddress {
  const id = getAddressRecordId(record);
  if (!id) throw new Error("The address service returned an address without an ID.");

  const labelId = getString(record, "addressLabelId");
  const labelName = getString(record, "addressLabel", "addressLabelName", "label", "labelName").toLowerCase();
  const labelFromId = Object.entries(ADDRESS_LABEL_IDS)
    .find(([, value]) => value.toLowerCase() === labelId.toLowerCase())?.[0];
  const labelFromName = ["home", "office", "other"].includes(labelName) ? labelName : "";
  const label = labelFromId || labelFromName;
  if (!label) throw new Error("The address service returned an unknown address label.");
  const mapsUrl = getString(record, "googleMapsUrl", "mapsUrl", "mapUrl");
  const mapCoordinates = getCoordinatesFromMapsUrl(mapsUrl);

  return {
    id,
    serverAddressId: id,
    label: label.charAt(0).toUpperCase() + label.slice(1) as CustomerAddress["label"],
    building: getString(record, "buildingName", "building", "villaName"),
    unit: getString(record, "flatOfficeNumber", "flatNumber", "officeNumber", "unit"),
    street: getString(record, "street"),
    area: getString(record, "area"),
    emirate: getString(record, "emirate"),
    landmark: getString(record, "landmark"),
    latitude: getNumber(record, "latitude", "lat") ?? mapCoordinates?.latitude ?? null,
    longitude: getNumber(record, "longitude", "lng", "long") ?? mapCoordinates?.longitude ?? null,
    mapsUrl,
    instructions: getString(record, "deliveryInstructions", "instructions"),
    isDefault: getBoolean(record, "isDefault", "default"),
  };
}

function toRequest(address: CustomerAddress): CustomerAddressRequest {
  return {
    addressLabelId: ADDRESS_LABEL_IDS[address.label],
    buildingName: address.building,
    flatOfficeNumber: address.unit,
    street: address.street,
    area: address.area,
    emirate: address.emirate,
    landmark: address.landmark,
    latitude: address.latitude,
    longitude: address.longitude,
    googleMapsUrl: address.mapsUrl,
    deliveryInstructions: address.instructions,
    isDefault: address.isDefault,
  };
}

function tokenHeaders(token: string) {
  if (!token) throw new Error("Sign in to load and save delivery addresses.");
  return {
    Authorization: `Bearer ${token}`,
  };
}

export async function fetchCustomerAddresses(token: string, signal?: AbortSignal): Promise<CustomerAddress[]> {
  const response = await apiClient.get("/customer/GetAlladdresses", {
    headers: tokenHeaders(token),
    signal,
  });
  assertApiSuccess(response.data);
  const records = findAddressRecords(response.data);
  if (!records) throw new Error("The address service returned an unexpected address list.");
  return records.map(normalizeAddress);
}

export async function fetchCustomerAddressById(token: string, addressId: string): Promise<CustomerAddress> {
  const response = await apiClient.get("/customer/GetaddressesbyID", {
    headers: tokenHeaders(token),
    params: { addressId },
  });
  assertApiSuccess(response.data);
  const records = findAddressRecords(response.data);
  if (!records?.[0]) throw new Error("The address service did not return the requested address.");
  return normalizeAddress(records[0]);
}

export async function deleteCustomerAddress(token: string, addressId: string): Promise<void> {
  if (!addressId) throw new Error("An address ID is required to delete an address.");
  const response = await apiClient.delete("/customer/Deleteaddressesbyid", {
    headers: tokenHeaders(token),
    params: { addressId },
  });
  assertApiSuccess(response.data);
}

function matchesAddress(record: CustomerAddress, address: CustomerAddress): boolean {
  return record.label === address.label &&
    record.building === address.building &&
    record.unit === address.unit &&
    record.street === address.street &&
    record.area === address.area &&
    record.emirate === address.emirate &&
    record.latitude === address.latitude &&
    record.longitude === address.longitude;
}

export async function persistCustomerAddress(token: string, address: CustomerAddress): Promise<CustomerAddress> {
  const headers = tokenHeaders(token);
  const request = toRequest(address);

  if (address.serverAddressId) {
    const response = await apiClient.put("/customer/Updateaddresses", request, {
      headers,
      params: { addressId: address.serverAddressId },
    });
    assertApiSuccess(response.data);
    return fetchCustomerAddressById(token, address.serverAddressId);
  }

  const response = await apiClient.post("/customer/SaveAddresses", request, { headers });
  assertApiSuccess(response.data);
  const newAddressId = getAddressId(response.data);
  if (newAddressId) return fetchCustomerAddressById(token, newAddressId);

  const addresses = await fetchCustomerAddresses(token);
  const savedAddress = [...addresses].reverse().find((item) => matchesAddress(item, address));
  if (!savedAddress) {
    throw new Error("The address was saved, but the service did not return its address ID. Refresh your addresses and try again.");
  }
  return savedAddress;
}
