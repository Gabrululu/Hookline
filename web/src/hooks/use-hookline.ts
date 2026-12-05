import { useQuery } from "@tanstack/react-query";
import { getApi } from "@/lib/api";

/** Shared queries. Polling gives a realtime feel without refresh. */
export const usePot = () =>
  useQuery({ queryKey: ["pot"], queryFn: () => getApi().getPot(), refetchInterval: 4000 });
export const usePayout = () =>
  useQuery({ queryKey: ["payout"], queryFn: () => getApi().getPayout(), refetchInterval: 3000 });
export const useAttempts = (address: string | null) =>
  useQuery({
    queryKey: ["attempts", address],
    queryFn: () => getApi().getAttempts(address ?? ""),
    enabled: !!address,
  });
export const useWinners = () =>
  useQuery({ queryKey: ["winners"], queryFn: () => getApi().getWinners() });
export const usePool = () =>
  useQuery({ queryKey: ["pool"], queryFn: () => getApi().getPool(), refetchInterval: 5000 });
export const useEnsName = (address: string) =>
  useQuery({
    queryKey: ["ens", address],
    queryFn: () => getApi().resolveName(address),
    staleTime: 60_000,
  });
export const useBankerProfile = () =>
  useQuery({
    queryKey: ["banker-profile"],
    queryFn: () => getApi().getBankerProfile(),
    refetchInterval: 30_000,
  });
