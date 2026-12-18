import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { readLocal, writeLocal } from "@/utils/storage";
import { addCartItemsBulk, getCartItems } from "@/api/cart.api";
import { hasQrFlowContext } from "@/api/axiosClient";
import { useCustomerAuth } from "@/context/CustomerAuthContext";
import { useSession } from "@/context/SessionContext";
import type { CartItem } from "@/types/cart.types";
import type { MenuItem } from "@/types/menu.types";

const CART_KEY = "ff_cart_v1";
const CART_ID_KEY = "ff_cart_id_v1";

interface CartContextValue {
  items: CartItem[];
  isCartReady: boolean;
  count: number;
  total: number;
  cartId: string | null;
  addToCart: (product: MenuItem, qty?: number) => Promise<void>;
  rebuildServerCart: () => Promise<string | null>;
  setQty: (productId: string, qty: number) => void;
  removeFromCart: (productId: string) => void;
  clearCart: () => void;
}

const CartContext = createContext<CartContextValue | undefined>(undefined);

function getTenantCartKey(companyId: string, branchId: string): string {
  return `${CART_KEY}:${encodeURIComponent(companyId)}:${encodeURIComponent(branchId)}`;
}

/**
 * Menu changes stay local; a fresh `cartId` is created by the bulk request
 * when checkout starts.
 */
export function CartProvider({ children }: { children: ReactNode }) {
  const { session, websiteConfig, websiteConfigStatus } = useSession();
  const { customer } = useCustomerAuth();
  const location = useLocation();
  const hasQrContext = hasQrFlowContext();
  const tenantCompanyId = hasQrContext
    ? session.source === "qr" ? session.companyId : null
    : websiteConfigStatus === "succeeded" ? websiteConfig?.companyId : null;
  const tenantBranchId = hasQrContext
    ? session.source === "qr" ? session.branchId : null
    : websiteConfigStatus === "succeeded" ? websiteConfig?.branchId : null;
  const storageKey =
    tenantCompanyId && tenantBranchId
      ? getTenantCartKey(tenantCompanyId, tenantBranchId)
      : null;
  const cartIdKey = storageKey ? `${storageKey}:${CART_ID_KEY}` : null;
  const [items, setItems] = useState<CartItem[]>([]);
  const [cartId, setCartId] = useState<string | null>(null);
  const [loadedStorageKey, setLoadedStorageKey] = useState<string | null>(null);
  const [hydratedCartId, setHydratedCartId] = useState<string | null>(null);
  const cartIdByStorageKeyRef = useRef(new Map<string, string | null>());
  const storageKeyRef = useRef(storageKey);
  storageKeyRef.current = storageKey;

  useEffect(() => {
    if (!storageKey || !cartIdKey) {
      setItems([]);
      setCartId(null);
      setLoadedStorageKey(null);
      return;
    }

    const savedItems = readLocal(storageKey, [] as CartItem[]);
    const savedCartId = readLocal(cartIdKey, null as string | null);
    cartIdByStorageKeyRef.current.set(storageKey, savedCartId);
    setItems(savedItems);
    setCartId(savedCartId);
    setLoadedStorageKey(storageKey);
  }, [cartIdKey, storageKey]);

  useEffect(() => {
    if (!storageKey || loadedStorageKey !== storageKey) return;
    const urlCartId = new URLSearchParams(location.search).get("cartId");
    if (urlCartId && urlCartId !== cartId) {
      persistItems([], storageKey);
      persistCartId(urlCartId, storageKey);
    }
  }, [cartId, loadedStorageKey, location.search, storageKey]);

  const persistItems = (next: CartItem[], key = storageKey) => {
    if (!key) return;
    writeLocal(key, next);
    if (storageKeyRef.current === key) setItems(next);
  };

  const persistCartId = (next: string | null, key = storageKey) => {
    if (!key) return;
    cartIdByStorageKeyRef.current.set(key, next);
    writeLocal(`${key}:${CART_ID_KEY}`, next);
    if (storageKeyRef.current === key) {
      setCartId(next);
    }
  };

  // Re-hydrate from the server once, whenever we have a cartId but the
  // local copy is empty (e.g. returning to the site after closing the tab).
  useEffect(() => {
    if (!storageKey || loadedStorageKey !== storageKey || !cartId || items.length > 0) return;
    let cancelled = false;
    getCartItems(cartId, session.sessionId)
      .then((serverItems) => {
        if (!cancelled && serverItems.length > 0) persistItems(serverItems, storageKey);
      })
      .catch((err) => {
        console.error("Could not load saved cart", err);
      })
      .finally(() => {
        if (!cancelled) setHydratedCartId(cartId);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cartId, items.length, loadedStorageKey, session.sessionId, storageKey]);

  const addToCart = (product: MenuItem, qty = 1): Promise<void> => {
    if (!storageKey || loadedStorageKey !== storageKey) {
      return Promise.reject(new Error("Restaurant details are still loading. Please try again."));
    }
    if (!tenantCompanyId || !tenantBranchId) {
      return Promise.reject(new Error("Restaurant details are not available. Please reload and try again."));
    }
    if (!Number.isInteger(qty) || qty < 1) {
      return Promise.reject(new Error("The item quantity must be at least one."));
    }

    const currentItems = readLocal(storageKey, [] as CartItem[]);
    const existing = currentItems.find((item) => item.id === product.id);
    const nextItems = existing
      ? currentItems.map((item) =>
          item.id === product.id ? { ...item, qty: item.qty + qty } : item
        )
      : [
          ...currentItems,
          {
            id: product.id,
            menuItemId: product.menuItemId || product.id,
            variant: product.variant,
            name: product.name,
            price: product.price,
            image: product.image,
            description: product.description || "",
            veg: product.veg,
            qty,
            restrictedForTakeaway: product.restrictedForTakeaway,
            restrictedForDelivery: product.restrictedForDelivery,
          },
        ];
    persistCartId(null, storageKey);
    persistItems(nextItems, storageKey);
    return Promise.resolve();
  };

  const rebuildServerCart = async (): Promise<string | null> => {
    if (!storageKey || loadedStorageKey !== storageKey) return null;
    const currentItems = readLocal(storageKey, [] as CartItem[]);
    if (!tenantCompanyId || !tenantBranchId || currentItems.length === 0) return null;

    const result = await addCartItemsBulk({
      companyId: tenantCompanyId,
      branchId: tenantBranchId,
      cartId: null,
      customerId: customer?.customerId || null,
      items: currentItems.map((item) => ({
        menuItemId: item.menuItemId || item.id,
        quantity: item.qty,
      })),
    });
    if (!result.cartId) throw new Error("Bulk cart API did not return a cart ID");

    const returnedItems = [...result.items];
    const itemsWithIds = currentItems.map((item) => {
      const menuItemId = item.menuItemId || item.id;
      const matchingIndex = returnedItems.findIndex((returned) => returned.menuItemId === menuItemId);
      if (matchingIndex < 0) {
        throw new Error(`Bulk cart API did not return an ID for "${item.name}"`);
      }
      const [returnedItem] = returnedItems.splice(matchingIndex, 1);
      return { ...item, cartItemId: returnedItem.cartItemId };
    });

    persistCartId(result.cartId, storageKey);
    persistItems(itemsWithIds, storageKey);
    return result.cartId;
  };

  const setQty = (productId: string, qty: number) => {
    if (!storageKey || loadedStorageKey !== storageKey) return;
    const currentItems = readLocal(storageKey, [] as CartItem[]);
    const next = qty <= 0
      ? currentItems.filter((item) => item.id !== productId)
      : currentItems.map((item) => item.id === productId ? { ...item, qty } : item);
    persistCartId(null, storageKey);
    persistItems(next, storageKey);
  };

  const removeFromCart = (productId: string) => {
    if (!storageKey || loadedStorageKey !== storageKey) return;
    const currentItems = readLocal(storageKey, [] as CartItem[]);
    persistCartId(null, storageKey);
    persistItems(currentItems.filter((item) => item.id !== productId), storageKey);
  };

  const clearCart = () => {
    if (!storageKey || loadedStorageKey !== storageKey) return;
    persistItems([], storageKey);
    persistCartId(null, storageKey);
  };

  const activeItems = loadedStorageKey === storageKey ? items : [];
  const activeCartId = loadedStorageKey === storageKey ? cartId : null;
  const isCartReady = Boolean(
    storageKey &&
      loadedStorageKey === storageKey &&
      (!activeCartId || activeItems.length > 0 || hydratedCartId === activeCartId)
  );
  const count = useMemo(() => activeItems.reduce((sum, i) => sum + i.qty, 0), [activeItems]);
  const total = useMemo(() => activeItems.reduce((sum, i) => sum + i.price * i.qty, 0), [activeItems]);

  const value: CartContextValue = {
    items: activeItems,
    isCartReady,
    count,
    total,
    cartId: activeCartId,
    addToCart,
    rebuildServerCart,
    setQty,
    removeFromCart,
    clearCart,
  };

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error("useCart must be used within a CartProvider");
  return ctx;
}
