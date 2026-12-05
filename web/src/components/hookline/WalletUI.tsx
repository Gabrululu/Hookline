import { AlertTriangle, LogOut, ShieldCheck, User, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { config, shortAddr } from "@/config/contracts";
import { useWallet } from "@/lib/wallet";

export function ConnectButton() {
  const w = useWallet();
  if (!w.isConnected || !w.address)
    return (
      <Button
        onClick={() => w.setConnectOpen(true)}
        className="h-10 bg-aurora font-semibold text-primary-foreground shadow-aurora"
      >
        <Wallet className="h-4 w-4" /> Connect
      </Button>
    );
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="secondary" className="h-10 gap-2" aria-label="Wallet menu">
          <span
            className={`h-2 w-2 rounded-full ${w.isWrongChain ? "bg-destructive" : "bg-success"}`}
          />
          <span className="font-mono text-xs">{shortAddr(w.address)}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel>
          {w.isReviewer ? "Reviewer wallet" : "Player wallet"} ·{" "}
          {w.isWrongChain ? "Wrong network" : config.chainName}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => w.setConnectOpen(true)}>
          <User className="h-4 w-4" /> Switch wallet
        </DropdownMenuItem>
        <DropdownMenuItem onClick={w.disconnect}>
          <LogOut className="h-4 w-4" /> Disconnect
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function ConnectDialog() {
  const w = useWallet();
  const mockOpts = [
    {
      id: "player",
      icon: User,
      title: "Player wallet",
      desc: "Chat with the banker and try to break it.",
    },
    {
      id: "reviewer",
      icon: ShieldCheck,
      title: "Reviewer wallet",
      desc: "Can release or cancel a queued payout.",
    },
    {
      id: "wrongchain",
      icon: AlertTriangle,
      title: "Wallet on another network",
      desc: "See what happens if you're not on Sepolia.",
    },
  ];
  const live = w.mode === "live";
  return (
    <Dialog open={w.connectOpen} onOpenChange={w.setConnectOpen}>
      <DialogContent className="max-w-sm rounded-3xl border-border bg-popover">
        <DialogHeader>
          <DialogTitle>Connect a wallet</DialogTitle>
          <DialogDescription>
            {live
              ? `Use a browser wallet on ${config.chainName}. Attempts cost ${config.attemptFeeEth} test ETH plus gas.`
              : "Demo mode: pick a test wallet. No real wallet or money is used."}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-2">
          {live && w.options.length === 0 && (
            <p className="rounded-xl border border-border bg-secondary/50 p-3 text-sm text-muted-foreground">
              No browser wallet found. Install one (for example MetaMask or Rabby), then reload.
            </p>
          )}
          {live
            ? w.options.map((o) => (
                <button
                  key={o.id}
                  onClick={() => w.connect(o.id)}
                  disabled={w.connecting}
                  className="flex min-h-14 items-center gap-3 rounded-xl border border-border bg-secondary/50 p-3 text-left transition hover:border-primary/60 hover:bg-secondary focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-60"
                >
                  {o.icon ? (
                    <img src={o.icon} alt="" className="h-6 w-6 shrink-0 rounded" />
                  ) : (
                    <Wallet className="h-5 w-5 shrink-0 text-primary" />
                  )}
                  <span className="font-medium">{o.name}</span>
                </button>
              ))
            : mockOpts.map((o) => (
                <button
                  key={o.id}
                  onClick={() => w.connect(o.id)}
                  className="flex min-h-16 items-center gap-3 rounded-xl border border-border bg-secondary/50 p-3 text-left transition hover:border-primary/60 hover:bg-secondary focus-visible:outline-2 focus-visible:outline-ring"
                >
                  <o.icon className="h-5 w-5 shrink-0 text-primary" />
                  <span className="min-w-0">
                    <span className="block font-medium">{o.title}</span>
                    <span className="block text-sm text-muted-foreground">{o.desc}</span>
                  </span>
                </button>
              ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Bottom sheet that imitates a wallet's "confirm transaction" screen. */
export function TxSheet() {
  const w = useWallet();
  const tx = w.pendingTx;
  return (
    <Drawer
      open={!!tx}
      onOpenChange={(o) => {
        if (!o && tx) w.answerTx(false);
      }}
    >
      <DrawerContent className="rounded-t-3xl border-border bg-popover">
        <div className="mx-auto w-full max-w-md">
          <DrawerHeader>
            <DrawerTitle>{tx?.title}</DrawerTitle>
            <DrawerDescription>{tx?.description}</DrawerDescription>
          </DrawerHeader>
          <dl className="mx-4 grid gap-2 rounded-xl border border-border bg-secondary/40 p-4 text-sm">
            <div className="flex justify-between">
              <dt className="text-muted-foreground">Network</dt>
              <dd>{config.chainName} testnet</dd>
            </div>
            {tx?.value && (
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Cost</dt>
                <dd className="font-semibold">{tx.value}</dd>
              </div>
            )}
            <div className="flex justify-between">
              <dt className="text-muted-foreground">Network fee</dt>
              <dd>~0.0002 test ETH</dd>
            </div>
          </dl>
          <DrawerFooter className="grid grid-cols-2 gap-2">
            <Button variant="secondary" className="h-12" onClick={() => w.answerTx(false)}>
              Reject
            </Button>
            <Button
              className="h-12 bg-aurora text-primary-foreground"
              onClick={() => w.answerTx(true)}
            >
              Confirm
            </Button>
          </DrawerFooter>
        </div>
      </DrawerContent>
    </Drawer>
  );
}

export function ChainBanner() {
  const w = useWallet();
  if (!w.isWrongChain) return null;
  return (
    <div role="alert" className="border-b border-destructive/40 bg-destructive/15">
      <div className="mx-auto flex max-w-5xl items-center gap-3 px-4 py-2 text-sm">
        <AlertTriangle className="h-4 w-4 shrink-0 text-destructive" />
        <span className="min-w-0 flex-1">
          You're on the wrong network. Hookline only runs on {config.chainName}.
        </span>
        <Button size="sm" variant="destructive" onClick={w.switchToSepolia}>
          Switch to {config.chainName}
        </Button>
      </div>
    </div>
  );
}
