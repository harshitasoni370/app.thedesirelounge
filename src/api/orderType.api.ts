import { apiClient } from "./axiosClient";
import { unwrapToArray } from "./normalize";
import type { OrderType } from "@/types/cart.types";

interface OrderTypeApiRecord {
  id?: string | number;
  name?: string;
}

export interface OrderTypeOption {
  id: string;
  name: string;
  value: OrderType;
}

function getOrderTypeValue(name: string): OrderType | null {
  switch (name.toLowerCase().replace(/[^a-z]/g, "")) {
    case "dinein":
      return "dine-in";
    case "takeaway":
      return "takeaway";
    case "homedelivery":
      return "home-delivery";
    default:
      return null;
  }
}

export async function fetchOrderTypes(branchId: string): Promise<OrderTypeOption[]> {
  const response = await apiClient.get("/Dropdown/DropPublicDownMaster", {
    params: { type: "ORDER_TYPE", branchId },
  });

  return unwrapToArray<OrderTypeApiRecord>(response.data)
    .map((record) => {
      const id = String(record.id ?? "").trim();
      const name = String(record.name ?? "").trim();
      const value = getOrderTypeValue(name);
      return id && name && value ? { id, name, value } : null;
    })
    .filter((option): option is OrderTypeOption => option !== null);
}
