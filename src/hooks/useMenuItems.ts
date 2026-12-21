import { useEffect, useState } from "react";
import { fetchMenuItems } from "@/api/menuItem.api";
import type { MenuItem } from "@/types/menu.types";

const DATA_REFRESH_INTERVAL_MS = 15_000;

interface UseMenuItemsResult {
  items: MenuItem[];
  isLoading: boolean;
  error: string | null;
}

/**
 * Loads items for a subcategory. Pass `filterByAvailability: true` to
 * only get items being served right now (uses the current
 * day-of-week/time); otherwise the full list is returned regardless
 * of serving hours.
 */
export function useMenuItems(
  companyId: string | null,
  branchId: string | null,
  subcategoryId: string | undefined,
  filterByAvailability = false,
  searchQuery = ""
): UseMenuItemsResult {
  const [items, setItems] = useState<MenuItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const search = searchQuery.trim();

  useEffect(() => {
    if (!companyId || !branchId || !subcategoryId) {
      setIsLoading(false);
      return;
    }

    const activeCompanyId = companyId;
    const activeBranchId = branchId;
    const activeSubcategoryId = subcategoryId;
    let cancelled = false;
    let hasLoaded = false;
    let refreshing = false;
    const debounceTimer = window.setTimeout(() => {
      void load();
    }, 300);

    async function load() {
      if (refreshing) return;
      refreshing = true;
      if (!hasLoaded) {
        setIsLoading(true);
        setError(null);
      }
      try {
        let dayOfWeek: number | null = null;
        let time: string | null = null;
        if (filterByAvailability) {
          const { getCurrentDayOfWeek, getCurrentTime } = await import("@/utils/dayTime");
          dayOfWeek = getCurrentDayOfWeek();
          time = getCurrentTime();
        }

        const result = await fetchMenuItems(activeCompanyId, activeBranchId, activeSubcategoryId, {
          dayOfWeek,
          time,
          search,
        });
        if (!cancelled) {
          setItems(result);
          setError(null);
          setIsLoading(false);
          hasLoaded = true;
        }
      } catch (err) {
        console.error(err);
        if (!cancelled && !hasLoaded) setError("Could not load items. Please try again.");
      } finally {
        refreshing = false;
        if (!cancelled && !hasLoaded) setIsLoading(false);
      }
    }

    const refreshIfVisible = () => {
      if (document.visibilityState === "visible") void load();
    };
    const intervalId = window.setInterval(refreshIfVisible, DATA_REFRESH_INTERVAL_MS);
    window.addEventListener("focus", refreshIfVisible);
    document.addEventListener("visibilitychange", refreshIfVisible);

    return () => {
      cancelled = true;
      window.clearTimeout(debounceTimer);
      window.clearInterval(intervalId);
      window.removeEventListener("focus", refreshIfVisible);
      document.removeEventListener("visibilitychange", refreshIfVisible);
    };
  }, [companyId, branchId, subcategoryId, filterByAvailability, search]);

  return { items, isLoading, error };
}
