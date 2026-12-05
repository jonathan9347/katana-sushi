import { useQuery } from "@tanstack/react-query";
import { api } from "../../../lib/api";
import type { PosProduct } from "./store";

type PosProductResponse = PosProduct & {
  is_available: boolean;
  is_included: boolean;
  is_sold_a_la_carte: boolean;
  cart_compatibility: NonNullable<PosProduct["cart_compatibility"]>;
};

export function usePosProductsQuery(enabled: boolean) {
  return useQuery({
    queryKey: ["products"],
    queryFn: async () =>
      (await api.get<{ products: PosProductResponse[] }>("/api/products?projection=pos")).data.products,
    enabled,
    staleTime: 5 * 60 * 1000,
    refetchOnMount: false,
    refetchOnWindowFocus: false
  });
}
