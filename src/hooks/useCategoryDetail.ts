import { useEffect, useState } from "react";
import { fetchCategoryById } from "@/api/category.api";
import { fetchSubCategoriesByCategory } from "@/api/subCategory.api";
import type { Category } from "@/types/menu.types";

const DATA_REFRESH_INTERVAL_MS = 15_000;

interface UseCategoryDetailResult {
  category: Category | null;
  isLoading: boolean;
  error: string | null;
}

/** Loads one category (by id, from the full list) plus its subcategories. */
export function useCategoryDetail(
  branchId: string | null,
  companyId: string | null,
  categoryId: string | undefined
): UseCategoryDetailResult {
  const [category, setCategory] = useState<Category | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!branchId || !categoryId) {
      setIsLoading(false);
      return;
    }

    let cancelled = false;
    let hasLoaded = false;
    let refreshing = false;

    async function load() {
      if (refreshing) return;
      refreshing = true;
      if (!hasLoaded) {
        setIsLoading(true);
        setError(null);
      }
      try {
        const cat = await fetchCategoryById(branchId as string, companyId, categoryId as string);
        if (!cat) throw new Error("Category not found");

        cat.subCategories = await fetchSubCategoriesByCategory(branchId as string, cat.id);

        if (!cancelled) {
          setCategory(cat);
          setError(null);
          setIsLoading(false);
          hasLoaded = true;
        }
      } catch (err) {
        console.error(err);
        if (!cancelled && !hasLoaded) setError("Could not load this category. Please try again.");
      } finally {
        refreshing = false;
        if (!cancelled && !hasLoaded) setIsLoading(false);
      }
    }

    void load();
    const refreshIfVisible = () => {
      if (document.visibilityState === "visible") void load();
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
  }, [branchId, companyId, categoryId]);

  return { category, isLoading, error };
}
