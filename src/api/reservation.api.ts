import { api } from "./axiosClient";
import { assertApiSuccess } from "./normalize";
import type { CreateReservationRequest, ReservationApiRecord } from "@/types/api.types";

const RESERVATION_ERROR_FALLBACK = "Could not submit reservation. Please try again later.";

export function getReservationErrorMessage(error: unknown): string {
  if (typeof error === "object" && error !== null && "response" in error) {
    const response = (error as { response?: { data?: unknown } }).response;
    const data = response?.data;
    if (typeof data === "object" && data !== null) {
      const record = data as Record<string, unknown>;
      for (const key of ["message", "Message", "error", "Error", "detail", "title"]) {
        const value = record[key];
        if (typeof value === "string" && value.trim()) return value.trim();
      }
    }
  }

  if (error instanceof Error && error.message.trim()) {
    if (!/^request failed with status code \d+$/i.test(error.message.trim())) {
      return error.message.trim();
    }
  }

  return RESERVATION_ERROR_FALLBACK;
}

/**
 * POST /Reservation/CraeteReservation
 * (The typo "Craete" is in the live API's own path — kept exactly as-is.)
 *
 * Called by checkout and returns the reservation id when the API includes
 * one in its response.
 */
export async function createReservation(
  payload: Partial<CreateReservationRequest> &
    Pick<CreateReservationRequest, "companyId" | "branchId" | "reservationDateTime" | "guestCount">,
  tableSessionId?: string | null,
  extraDeviceId?: string | null,
): Promise<ReservationApiRecord | null> {
  const normalized: CreateReservationRequest = {
    companyId: payload.companyId,
    branchId: payload.branchId,
    moduleId: payload.moduleId || "3e340f23-d842-47f0-98e8-b0d458dc22dd",
    customerId: payload.customerId ?? null,
    guestCount: Number(payload.guestCount) || 1,
    reservationDateTime: payload.reservationDateTime,
    reservationTitle: payload.reservationTitle ?? null,
    ...(payload.tableId ? { tableId: payload.tableId } : {}),
    specialRequest: payload.specialRequest || "",
    extraDetails: payload.extraDetails ?? null,
    deviceId: payload.deviceId || extraDeviceId || "",
  };

  const res = await api({
    method: "post",
    url: "/Reservation/CraeteReservation",
    data: normalized,
    headers: tableSessionId ? { "Table-Session-Id": tableSessionId } : undefined,
  });
  assertApiSuccess(res.data);
  const body = res.data as { data?: ReservationApiRecord; result?: ReservationApiRecord } & ReservationApiRecord;
  const record = body.data || body.result || body;
  return record && typeof record === "object" ? record : null;
}
