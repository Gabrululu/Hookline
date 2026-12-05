/**
 * Wallet context used by the whole UI. Two implementations with the same surface:
 * - mock (VITE_USE_MOCK=true): pick a demo wallet, transactions confirmed in an in-app sheet;
 * - live: a real browser wallet through wagmi on Sepolia. The wallet itself shows the confirmation,
 *   so `requestTx` resolves immediately and LiveApi sends the transaction.
 */
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { toast } from "sonner";
import { WagmiProvider, useAccount, useConnect, useDisconnect, useSwitchChain } from "wagmi";
import { config } from "@/config/contracts";
import { wagmiConfig } from "@/lib/chain";

const SEPOLIA = config.chainId as (typeof wagmiConfig.chains)[number]["id"];

export type TxRequest = { title: string; description: string; value?: string };
type Pending = TxRequest & { resolve: (ok: boolean) => void };
export type MockWalletKind = "player" | "reviewer" | "wrongchain";
export type WalletOption = { id: string; name: string; icon?: string | undefined };

type WalletCtx = {
  mode: "mock" | "live";
  address: string | null;
  chainId: number | null;
  isConnected: boolean;
  isWrongChain: boolean;
  isReviewer: boolean;
  connectOpen: boolean;
  setConnectOpen: (o: boolean) => void;
  /** Live mode: the browser wallets found. Mock mode: the demo wallets. */
  options: WalletOption[];
  connect: (optionId: string) => void;
  connecting: boolean;
  disconnect: () => void;
  switchToSepolia: () => void;
  /** Mock: opens the confirmation sheet and resolves true if the user confirms. Live: resolves true. */
  requestTx: (req: TxRequest) => Promise<boolean>;
  pendingTx: Pending | null;
  answerTx: (ok: boolean) => void;
};

const Ctx = createContext<WalletCtx | null>(null);
export const PLAYER_ADDRESS = "0x3cD8a51F02b7E6c9A4d3B2e1F0a9C8d7E6b5A4f3";

const MOCK_OPTIONS: WalletOption[] = [
  { id: "player", name: "Player wallet" },
  { id: "reviewer", name: "Reviewer wallet" },
  { id: "wrongchain", name: "Wallet on another network" },
];

const isReviewerAddr = (a: string | null) =>
  !!a && a.toLowerCase() === config.reviewerAddress.toLowerCase();

function MockWalletProvider({ children }: { children: ReactNode }) {
  const [address, setAddress] = useState<string | null>(null);
  const [chainId, setChainId] = useState<number | null>(null);
  const [connectOpen, setConnectOpen] = useState(false);
  const [pendingTx, setPendingTx] = useState<Pending | null>(null);
  const pendingRef = useRef<Pending | null>(null);

  const connect = useCallback((id: string) => {
    setAddress(id === "reviewer" ? config.reviewerAddress : PLAYER_ADDRESS);
    setChainId(id === "wrongchain" ? 1 : config.chainId);
    setConnectOpen(false);
  }, []);

  const requestTx = useCallback(
    (req: TxRequest) =>
      new Promise<boolean>((resolve) => {
        const p = { ...req, resolve };
        pendingRef.current = p;
        setPendingTx(p);
      }),
    [],
  );

  const answerTx = useCallback((ok: boolean) => {
    pendingRef.current?.resolve(ok);
    pendingRef.current = null;
    setPendingTx(null);
  }, []);

  const value: WalletCtx = {
    mode: "mock",
    address,
    chainId,
    isConnected: !!address,
    isWrongChain: !!address && chainId !== config.chainId,
    isReviewer: isReviewerAddr(address),
    connectOpen,
    setConnectOpen,
    options: MOCK_OPTIONS,
    connect,
    connecting: false,
    disconnect: () => {
      setAddress(null);
      setChainId(null);
    },
    switchToSepolia: () => setChainId(config.chainId),
    requestTx,
    pendingTx,
    answerTx,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

function LiveWalletInner({ children }: { children: ReactNode }) {
  const account = useAccount();
  const { connectors, connect, isPending } = useConnect();
  const { disconnect } = useDisconnect();
  const { switchChain } = useSwitchChain();
  const [connectOpen, setConnectOpen] = useState(false);

  const options = useMemo(
    () =>
      connectors.map((c) => ({
        id: c.uid,
        name: c.name === "Injected" ? "Browser wallet" : c.name,
        icon: c.icon,
      })),
    [connectors],
  );
  const address = account.address ?? null;
  const chainId = account.chainId ?? null;

  const value: WalletCtx = {
    mode: "live",
    address,
    chainId,
    isConnected: account.isConnected && !!address,
    isWrongChain: account.isConnected && chainId !== config.chainId,
    isReviewer: isReviewerAddr(address),
    connectOpen,
    setConnectOpen,
    options,
    connect: (uid) => {
      const connector = connectors.find((c) => c.uid === uid);
      if (!connector) return;
      connect(
        { connector, chainId: SEPOLIA },
        {
          onSuccess: () => setConnectOpen(false),
          onError: (e) =>
            toast.error("Could not connect", {
              description: /provider not found/i.test(e.message)
                ? "No browser wallet found. Install one, then reload."
                : (e.message.split(/\r?\n/)[0] ?? "Please try again."),
            }),
        },
      );
    },
    connecting: isPending,
    disconnect: () => disconnect(),
    switchToSepolia: () => switchChain({ chainId: SEPOLIA }),
    requestTx: async () => true,
    pendingTx: null,
    answerTx: () => {},
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function WalletProvider({ children }: { children: ReactNode }) {
  if (config.useMock) return <MockWalletProvider>{children}</MockWalletProvider>;
  return (
    <WagmiProvider config={wagmiConfig}>
      <LiveWalletInner>{children}</LiveWalletInner>
    </WagmiProvider>
  );
}

export function useWallet() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useWallet must be used inside WalletProvider");
  return c;
}
