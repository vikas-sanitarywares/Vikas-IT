import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type ReservationFilter } from "./api";

export const useConfig = () =>
  useQuery({ queryKey: ["config"], queryFn: api.config, staleTime: 60_000, retry: 1 });

export const useSummary = () => useQuery({ queryKey: ["summary"], queryFn: api.summary });

/** All products with their opening / in / out / balance. Several thousand rows, loaded once and
 *  filtered, sorted and paged in the browser. */
export const useProducts = () => useQuery({ queryKey: ["products"], queryFn: api.products, staleTime: 30_000 });

/** The shop's brands, with those saved in Product import. */
export const useBrands = () => useQuery({ queryKey: ["brands"], queryFn: api.brands, staleTime: 60_000 });

/** The same brands with their number of products (admin). */
export const useBrandList = (enabled = true) => useQuery({ queryKey: ["brand-list"], queryFn: api.brandList, enabled });

export const useWaiting = () => useQuery({ queryKey: ["waiting"], queryFn: api.waiting });

/** Asked again every 10 minutes, so a date that passes shows on a screen left open. */
export const useReservations = (f: ReservationFilter, enabled = true) =>
  useQuery({ queryKey: ["reservations", f], queryFn: () => api.reservations(f), enabled, refetchInterval: 600_000 });

export const useProduct = (id: number) =>
  useQuery({ queryKey: ["product", id], queryFn: () => api.product(id), enabled: id > 0 });

/** Call after anything that changes stock, so every screen shows fresh numbers. */
export function useRefreshStock() {
  const qc = useQueryClient();
  return () =>
    Promise.all(
      ["summary", "brands", "brand-list", "products", "product", "ledger", "history", "barcodes", "waiting", "stock-count", "count-history", "reservations"].map((k) =>
        qc.invalidateQueries({ queryKey: [k] }),
      ),
    );
}
