import { api, getTableSessionId } from "./axiosClient";
import { assertApiSuccess, extractCartId, extractCartItems } from "./normalize";
import type { AddCartBulkRequest, RemoveCartItemRequest, UpdateCartQuantityRequest } from "@/types/api.types";
import type { CartItem } from "@/types/cart.types";

export interface AddCartBulkItemResult {
  cartItemId: string;
  menuItemId: string;
}

export interface AddCartBulkResult {
  cartId: string | null;
  items: AddCartBulkItemResult[];
}

export function getCartMutationErrorMessage(error: unknown): string {
  if (typeof error === "object" && error !== null && "response" in error) {
    const response = (error as { response?: { data?: unknown } }).response;
    const data = response?.data;
    if (data && typeof data === "object") {
      const record = data as Record<string, unknown>;
      for (const key of ["message", "Message", "error", "Error", "detail", "title"]) {
        const message = record[key];
        if (typeof message === "string" && message.trim()) return message.trim();
      }
    }
  }

  if (error instanceof Error && error.message.trim() && !/^request failed with status code \d+$/i.test(error.message.trim())) {
    return error.message.trim();
  }
  return "Could not add this item to your cart. Please try again.";
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function extractAddedCartItems(payload: unknown): AddCartBulkItemResult[] {
  const data = asRecord(asRecord(payload)?.data);
  const records = data?.items;
  if (!Array.isArray(records)) return [];

  return records.flatMap((record): AddCartBulkItemResult[] => {
    const item = asRecord(record);
    const cartItemId = item?.cartItemId ?? item?.uidCartItemId;
    const menuItemId = item?.menuItemId ?? item?.uidMenuItemId;
    return typeof cartItemId === "string" && cartItemId &&
      typeof menuItemId === "string" && menuItemId
      ? [{ cartItemId, menuItemId }]
      : [];
  });
}

/** POST /Cart/addcartbulk */
export async function addCartItemsBulk(payload: AddCartBulkRequest): Promise<AddCartBulkResult> {
  const body: AddCartBulkRequest = {
    ...payload,
    cartId: getTableSessionId() ? null : payload.cartId,
  };
  const res = await api({ method: "post", url: "/Cart/addcartbulk", data: body });
  assertApiSuccess(res.data);

  const cartId = extractCartId(res.data);
  return { cartId, items: extractAddedCartItems(res.data) };
}

/** DELETE /Cart/removeitem */
export async function removeCartItem(cartId: string, cartItemId: string): Promise<void> {
  const payload: RemoveCartItemRequest = { cartId, cartItemId };
  const res = await api({ method: "delete", url: "/Cart/removeitem", data: payload });
  assertApiSuccess(res.data);
}

/** PUT /Cart/updatequantity */
export async function updateCartQuantity(cartId: string, cartItemId: string, quantity: number): Promise<void> {
  const payload: UpdateCartQuantityRequest = { cartId, cartItemId, quantity };
  const res = await api({ method: "put", url: "/Cart/updatequantity", data: payload });
  assertApiSuccess(res.data);
}

/** GET /Cart/getcartitems/{cartId} — used to re-hydrate the cart on page load. */
export async function getCartItems(cartId: string, tableSessionId?: string | null): Promise<CartItem[]> {
  const res = await api({
    method: "get",
    url: `/Cart/getcartitems/${cartId}`,
    headers: tableSessionId ? { "Table-Session-Id": tableSessionId } : undefined,
  });
  assertApiSuccess(res.data);
  return extractCartItems(res.data);
}