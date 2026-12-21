import { readLocal, writeLocal } from "@/utils/storage";
import type { CustomerAddress } from "@/types/cart.types";

function addressKey(customerId: string): string {
  return `ff_customer_addresses_v1:${customerId}`;
}

export function readCustomerAddresses(customerId: string): CustomerAddress[] {
  if (!customerId) return [];
  return readLocal<CustomerAddress[]>(addressKey(customerId), []);
}

export function writeCustomerAddresses(customerId: string, addresses: CustomerAddress[]): void {
  if (!customerId) return;
  writeLocal(addressKey(customerId), addresses);
}

export function saveCustomerAddress(customerId: string, address: CustomerAddress): CustomerAddress[] {
  const current = readCustomerAddresses(customerId);
  const exists = current.some((item) => item.id === address.id);
  const next = current
    .filter((item) => item.id !== address.id)
    .map((item) => (address.isDefault ? { ...item, isDefault: false } : item));
  next.push({
    ...address,
    isDefault: address.isDefault || !exists && current.length === 0,
  });
  if (!next.some((item) => item.isDefault) && next.length > 0) {
    next[0] = { ...next[0], isDefault: true };
  }
  writeCustomerAddresses(customerId, next);
  return next;
}

export function removeCustomerAddress(customerId: string, addressId: string): CustomerAddress[] {
  const current = readCustomerAddresses(customerId);
  const removedDefault = current.some((item) => item.id === addressId && item.isDefault);
  const next = current.filter((item) => item.id !== addressId);
  if (removedDefault && next.length > 0) next[0] = { ...next[0], isDefault: true };
  writeCustomerAddresses(customerId, next);
  return next;
}