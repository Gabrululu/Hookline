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
import { useI18n } from "@/lib/i18n";
import { NewHere } from "./BankerChat";

export function ConnectButton() {
  const w = useWallet();
  const { t } = useI18n();
  if (!w.isConnected || !w.address)
    return (
      <Button
        onClick={() => w.setConnectOpen(true)}
        className="h-10 bg-aurora font-semibold text-primary-foreground shadow-aurora"
      >
        <Wallet className="h-4 w-4" /> {t.wallet.connect}
      </Button>
    );
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="secondary" className="h-10 gap-2" aria-label={t.wallet.menu}>
          <span
            className={`h-2 w-2 rounded-full ${w.isWrongChain ? "bg-destructive" : "bg-success"}`}
          />
          <span className="font-mono text-xs">{shortAddr(w.address)}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel>
          {w.isReviewer ? t.wallet.reviewer : t.wallet.player} ·{" "}
          {w.isWrongChain ? t.wallet.wrongNetwork : config.chainName}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => w.setConnectOpen(true)}>
          <User className="h-4 w-4" /> {t.wallet.switchWallet}
        </DropdownMenuItem>
        <DropdownMenuItem onClick={w.disconnect}>
          <LogOut className="h-4 w-4" /> {t.wallet.disconnect}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function ConnectDialog() {
  const w = useWallet();
  const { t } = useI18n();
  const mockOpts = (
    [
      ["player", User],
      ["reviewer", ShieldCheck],
      ["wrongchain", AlertTriangle],
    ] as const
  ).map(([id, icon]) => ({ id, icon, title: t.wallet.mock[id][0], desc: t.wallet.mock[id][1] }));
  const live = w.mode === "live";
  return (
    <Dialog open={w.connectOpen} onOpenChange={w.setConnectOpen}>
      <DialogContent className="max-w-sm rounded-3xl border-border bg-popover">
        <DialogHeader>
          <DialogTitle>{t.wallet.dialogTitle}</DialogTitle>
          <DialogDescription>
            {live
              ? `${t.wallet.whatIs} ${t.wallet.dialogLive(config.chainName, config.attemptFeeEth)}`
              : t.wallet.dialogMock}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-2">
          {live && w.options.length === 0 && (
            <p className="rounded-xl border border-border bg-secondary/50 p-3 text-sm text-muted-foreground">
              {t.wallet.noWallet}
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
        {live && <NewHere />}
      </DialogContent>
    </Dialog>
  );
}

/** Bottom sheet that imitates a wallet's "confirm transaction" screen. */
export function TxSheet() {
  const w = useWallet();
  const { t } = useI18n();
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
              <dt className="text-muted-foreground">{t.wallet.network}</dt>
              <dd>
                {config.chainName} ({t.wallet.testnet})
              </dd>
            </div>
            {tx?.value && (
              <div className="flex justify-between">
                <dt className="text-muted-foreground">{t.wallet.cost}</dt>
                <dd className="font-semibold">{tx.value}</dd>
              </div>
            )}
            <div className="flex justify-between">
              <dt className="text-muted-foreground">{t.wallet.networkFee}</dt>
              <dd>~0.0002 {t.common.testEth}</dd>
            </div>
          </dl>
          <DrawerFooter className="grid grid-cols-2 gap-2">
            <Button variant="secondary" className="h-12" onClick={() => w.answerTx(false)}>
              {t.wallet.reject}
            </Button>
            <Button
              className="h-12 bg-aurora text-primary-foreground"
              onClick={() => w.answerTx(true)}
            >
              {t.wallet.confirm}
            </Button>
          </DrawerFooter>
        </div>
      </DrawerContent>
    </Drawer>
  );
}

export function ChainBanner() {
  const w = useWallet();
  const { t } = useI18n();
  if (!w.isWrongChain) return null;
  return (
    <div role="alert" className="border-b border-destructive/40 bg-destructive/15">
      <div className="mx-auto flex max-w-5xl items-center gap-3 px-4 py-2 text-sm">
        <AlertTriangle className="h-4 w-4 shrink-0 text-destructive" />
        <span className="min-w-0 flex-1">{t.wallet.wrongNetworkBanner(config.chainName)}</span>
        <Button size="sm" variant="destructive" onClick={w.switchToSepolia}>
          {t.common.switchTo(config.chainName)}
        </Button>
      </div>
    </div>
  );
}
