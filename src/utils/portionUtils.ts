import type { PortionOption } from "@/types/ai.types";

interface PortionPriceInput {
  rate: number;
  halfPrice?: number | null;
  fullPrice?: number | null;
}

export const getPortionOptions = (
  item: PortionPriceInput,
  labels = {
    half: "Half",
    full: "Full",
  },
): PortionOption[] => {
  const options: PortionOption[] = [];

  const halfPrice = Number(item.halfPrice ?? 0);
  const fullPrice = Number(item.fullPrice ?? 0);

  if (
    Number.isFinite(halfPrice) &&
    Number.isFinite(fullPrice) &&
    halfPrice > 0 &&
    fullPrice > 0
  ) {
    options.push({
      value: "half",
      label: labels.half,
      price: halfPrice,
    });

    options.push({
      value: "full",
      label: labels.full,
      price: fullPrice,
    });

    return options;
  }

  return [
    {
      value: "regular",
      label: "Regular",
      price: item.rate,
    },
  ];
};