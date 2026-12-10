import { useEffect, useState } from "react";
import { fetchCategories } from "@/api/category.api";
import { fetchSubCategoriesByCategory } from "@/api/subCategory.api";
import type { Category } from "@/types/menu.types";

const DATA_REFRESH_INTERVAL_MS = 15_000;

interface UseCategoriesResult {
  categories: Category[];
  isLoading: boolean;
  error: string | null;
}

const categoriesCache = new Map<string, Category[]>();
const categoriesRequests = new Map<string, Promise<Category[]>>();

/**
 * Loads the top-level categories for the branch, then loads each
 * category's subcategories by sending that category's id into
 * GetSubCategory (confirmed flow — see subCategory.api.ts).
 */
export function useCategories(branchId: string | null, companyId: string | null): UseCategoriesResult {
  const initialCacheKey = branchId ? `${companyId || ""}:${branchId}` : "";
  const initialCategories = initialCacheKey ? categoriesCache.get(initialCacheKey) || [] : [];
  const [categories, setCategories] = useState<Category[]>(initialCategories);
  const [isLoading, setIsLoading] = useState(initialCategories.length === 0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!branchId) {
      setIsLoading(false);
      return;
    }

    let cancelled = false;
    let hasLoaded = false;
    let refreshing = false;
    const cacheKey = `${companyId || ""}:${branchId}`;
    const cached = categoriesCache.get(cacheKey);
    if (cached) {
      setCategories(cached);
      setIsLoading(false);
      hasLoaded = true;
    }

    async function load(forceRefresh = false) {
      if (refreshing) return;
      refreshing = true;
      if (!hasLoaded) {
        setIsLoading(true);
        setError(null);
      }
      try {
        const existingCache = !forceRefresh && categoriesCache.get(cacheKey);
        if (existingCache) {
          if (!cancelled) {
            setCategories(existingCache);
            setIsLoading(false);
            hasLoaded = true;
          }
          return;
        }

        let request = categoriesRequests.get(cacheKey);
        if (!request) {
          request = fetchCategories(branchId as string, companyId).then(async (cats) => {
            const withSubs = await Promise.all(
              cats.map(async (c) => ({
                ...c,
                subCategories: await fetchSubCategoriesByCategory(branchId as string, c.id),
              }))
            );
            categoriesCache.set(cacheKey, withSubs);
            return withSubs;
          });
          categoriesRequests.set(cacheKey, request);
        }

        const withSubs = await request;

        if (!cancelled) {
          setCategories(withSubs);
          setError(null);
          setIsLoading(false);
          hasLoaded = true;
        }
      } catch (err) {
        console.error(err);
        if (!cancelled && !hasLoaded && categoriesCache.get(cacheKey)?.length) {
          setCategories(categoriesCache.get(cacheKey) || []);
          setError(null);
        } else if (!cancelled && !hasLoaded) {
          setError("Could not load the menu. Please try again.");
        }
      } finally {
        categoriesRequests.delete(cacheKey);
        refreshing = false;
        if (!cancelled && !hasLoaded) setIsLoading(false);
      }
    }

    void load();
    const refreshIfVisible = () => {
      if (document.visibilityState === "visible") void load(true);
    };
    const intervalId = window.setInterval(refreshIfVisible, DATA_REFRESH_INTERVAL_MS);
    window.addEventListener("focus", refreshIfVisible);
    document.addEventListener("visibilitychange", refreshIfVisible);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      window.removeEventListener("focus", refreshIfVisible);
      document.removeEventListener("visibilitychange", refreshIfVisible);
    };
  }, [branchId, companyId]);

  return { categories, isLoading, error };
}
