/**
 * Mock wallet. Mirrors the wagmi surface we need (address, chain, connect,
 * switch chain, send tx) so it can be swapped for wagmi + RainbowKit later.
 */
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import { config } from "@/config/contracts";

export type TxRequest = { title: string; description: string; value?: string };
type Pending = TxRequest & { resolve: (ok: boolean) => void };

type WalletCtx = {
  address: string | null;
  chainId: number | null;
  isConnected: boolean;
  isWrongChain: boolean;
  isReviewer: boolean;
  connectOpen: boolean;
  setConnectOpen: (o: boolean) => void;
  connect: (as: "player" | "reviewer" | "wrongchain") => void;
  disconnect: () => void;
  switchToSepolia: () => void;
  /** Opens the confirmation sheet. Resolves true if the user confirms. */
  requestTx: (req: TxRequest) => Promise<boolean>;
  pendingTx: Pending | null;
  answerTx: (ok: boolean) => void;
};

const Ctx = createContext<WalletCtx | null>(null);
export const PLAYER_ADDRESS = "0x3cD8a51F02b7E6c9A4d3B2e1F0a9C8d7E6b5A4f3";

export function WalletProvider({ children }: { children: ReactNode }) {
  const [address, setAddress] = useState<string | null>(null);
  const [chainId, setChainId] = useState<number | null>(null);
  const [connectOpen, setConnectOpen] = useState(false);
  const [pendingTx, setPendingTx] = useState<Pending | null>(null);
  const pendingRef = useRef<Pending | null>(null);

  const connect = useCallback((as: "player" | "reviewer" | "wrongchain") => {
    setAddress(as === "reviewer" ? config.reviewerAddress : PLAYER_ADDRESS);
    setChainId(as === "wrongchain" ? 1 : config.chainId);
    setConnectOpen(false);
  }, []);

  const requestTx = useCallback((req: TxRequest) => new Promise<boolean>((resolve) => {
    const p = { ...req, resolve };
    pendingRef.current = p;
    setPendingTx(p);
  }), []);

  const answerTx = useCallback((ok: boolean) => {
    pendingRef.current?.resolve(ok);
    pendingRef.current = null;
    setPendingTx(null);
  }, []);

  const value: WalletCtx = {
    address, chainId, isConnected: !!address,
    isWrongChain: !!address && chainId !== config.chainId,
    isReviewer: !!address && address.toLowerCase() === config.reviewerAddress.toLowerCase(),
    connectOpen, setConnectOpen, connect,
    disconnect: () => { setAddress(null); setChainId(null); },
    switchToSepolia: () => setChainId(config.chainId),
    requestTx, pendingTx, answerTx,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useWallet() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useWallet must be used inside WalletProvider");
  return c;
}
