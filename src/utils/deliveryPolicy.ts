export interface DeliveryPolicy {
  serviceableAreas: string[] | null;
  deliveryCharge: number | null;
}

const AREA_KEYS = ["serviceableAreas", "serviceAreas", "deliveryAreas", "deliveryEmirates", "serviceableEmirates"];
const CHARGE_KEYS = ["deliveryCharge", "deliveryFee", "deliveryCharges", "decDeliveryCharge"];
const DEFAULT_SERVICEABLE_AREAS = ["Dubai"];
const DEFAULT_DELIVERY_CHARGE = 0;

function findValue(source: unknown, keys: string[], depth = 0): unknown {
  if (!source || typeof source !== "object" || depth > 8) return undefined;
  const record = source as Record<string, unknown>;
  const key = Object.keys(record).find((candidate) => keys.includes(candidate.toLowerCase()));
  if (key) return record[key];
  for (const child of Object.values(record)) {
    const found = findValue(child, keys, depth + 1);
    if (found !== undefined) return found;
  }
  return undefined;
}

function normalizeAreas(value: unknown): string[] | null {
  let entries: unknown = value;
  if (typeof entries === "string") {
    const trimmed = entries.trim();
    if (!trimmed) return null;
    try {
      entries = JSON.parse(trimmed) as unknown;
    } catch {
      entries = trimmed.split(",");
    }
  }
  if (!Array.isArray(entries)) return null;
  const areas = entries
    .map((entry) => {
      if (typeof entry === "string") return entry.trim();
      if (!entry || typeof entry !== "object") return "";
      const record = entry as Record<string, unknown>;
      const name = Object.entries(record).find(([key]) => ["name", "area", "emirate", "location"].includes(key.toLowerCase()))?.[1];
      return typeof name === "string" ? name.trim() : "";
    })
    .filter(Boolean);
  return areas.length ? areas : null;
}

export function getDeliveryPolicy(config: unknown): DeliveryPolicy {
  const configuredAreas =
    normalizeAreas(findValue(config, AREA_KEYS.map((key) => key.toLowerCase()))) ||
    normalizeAreas(import.meta.env.VITE_DELIVERY_AREAS) ||
    [];
  const rawAreas = [...new Set([...configuredAreas, ...DEFAULT_SERVICEABLE_AREAS])];
  const configCharge = findValue(config, CHARGE_KEYS.map((key) => key.toLowerCase()));
  const rawCharge = configCharge == null || configCharge === "" ? import.meta.env.VITE_DELIVERY_CHARGE : configCharge;
  const charge = typeof rawCharge === "number" ? rawCharge : Number(rawCharge);
  return {
    serviceableAreas: rawAreas,
    deliveryCharge: rawCharge == null
      ? DEFAULT_DELIVERY_CHARGE
      : Number.isFinite(charge) && charge >= 0 ? charge : null,
  };
}

export function isAddressServiceable(area: string, emirate: string, serviceableAreas: string[] | null): boolean {
  if (!serviceableAreas?.length) return false;
  const location = `${area} ${emirate}`.toLowerCase();
  return serviceableAreas.some((candidate) => location.includes(candidate.trim().toLowerCase()));
}