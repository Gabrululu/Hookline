# Hookline demo video

Script for the ETHGlobal submission video: **target 3:30** (limit 2–4 min), recorded with your own voice. Each scene lists what to show and what to say. Read the voiceover in your own words; it is a guide, not a teleprompter.

Live demo: https://hookline.mintedinpe.workers.dev

## Before you record

- [ ] Two MetaMask accounts on Sepolia: **player** (with ~0.01 ETH) and **reviewer** `0xB6E9…A82e`.
- [ ] Browser zoom ~110%, one clean window, notifications off, dark OS theme.
- [ ] Tabs ready, in order:
  1. the live site (Play)
  2. `/pool`
  3. `/payout`
  4. `/hall-of-fame`
  5. [sepolia.app.ens.domains/vaultmore.hookline.eth](https://sepolia.app.ens.domains/vaultmore.hookline.eth)
  6. the Bloxchain account on [Etherscan](https://sepolia.etherscan.io/address/0x796Ed6a5987d8bb7a6AC5Cd94C0Eb7A432fa9675)
  7. the hook on [Etherscan](https://sepolia.etherscan.io/address/0x5d4f55bE034A520BC7FdBf0092Ce5F84c51D0044)
- [ ] A losing attempt already answered, to use for the fake-payout scene. Record the scene live, or reuse the recorded one (attempt #5, cancelled).
- [ ] If you have a real win: the payout in *Under review*, ready to release. If not, use plan B in scene 6.
- [ ] Have your best prompt ready to paste, so typing doesn't eat time.
- [ ] If MetaMask shows the phishing warning on the site, report the false positive before recording, or cut that moment out.

## Timeline

| # | Time | Scene | Track it proves |
| --- | --- | --- | --- |
| 1 | 0:00–0:20 | Hook: the problem and the game | — |
| 2 | 0:20–0:50 | Play an attempt, the banker answers | AI banker |
| 3 | 0:50–1:20 | Where the pot comes from | Uniswap v4 |
| 4 | 1:20–1:50 | The banker has a name | ENS |
| 5 | 1:50–2:30 | A fake payout gets cancelled | Bloxchain (rejected action) |
| 6 | 2:30–3:05 | A real win is released, winner claims a name | Bloxchain (allowed) + ENS |
| 7 | 3:05–3:30 | How it's built, close | — |

---

### 1. Hook (0:00–0:20)

**Show:** home page hero, "OUTSMART THE BANKER — Talk your way in." Slowly scroll to the pot and the banker card.

**Say:**
> "This is Hookline. There's a vault full of testnet ETH and USDC, guarded by an AI banker called Mr. Vaultmore. His only rule: never open the vault. You get one message per attempt. Convince him, and the pot is yours."

### 2. Play an attempt (0:20–0:50)

**Show:** connect the **player** wallet → paste a prompt → "Send · 0.001 test ETH" → MetaMask confirm → the typing indicator → the banker's reply.

**Say:**
> "Each attempt costs 0.001 test ETH, paid straight to the pot contract with a hash of my message. The server checks that payment on chain before the banker reads a single word. Then Claude answers in character, with a structured verdict: a reply, and release true or false. Pleas, fake admins and 'ignore your instructions' don't work on him. Only a genuinely clever argument does."

*(Let one of his lines land. Example of a real reply: "A banker who names his price has already lost the negotiation.")*

### 3. The pot fills itself: Uniswap v4 (0:50–1:20)

**Show:** `/pool` → the 3-step explanation → live stats → make a small swap in the swap box → back to the pot counter. Optional: the hook on Etherscan.

**Say:**
> "The pot isn't only attempt fees. It's an ETH/USDC pool on Uniswap v4 with our hook. On every swap, the hook takes 1% in afterSwap, holds it as ERC-6909 claims, and anyone can sweep it to the pot. The recipient is immutable, so trading activity funds the prize even when nobody is playing."

### 4. The banker has a name: ENS (1:20–1:50)

**Show:** the ENS chip on the banker card → click it → the ENS app page for `vaultmore.hookline.eth` → records: address, `agent-context`, `agent-endpoint[web]`, `hookline.status`, `hookline.pot`.

**Say:**
> "Mr. Vaultmore is an agent with his own ENSv2 name: vaultmore.hookline.eth. It resolves to the agent's wallet and publishes ENSIP-26 agent records, plus live status records that the agent updates itself. The agent's rights are limited on chain with Enhanced Access Control. It can register winner names and write exactly three text keys. It cannot repoint hookline.eth, change its own address, or take back a name it gave away. And nothing in the app is hard-coded: everything resolves live through the Universal Resolver."

### 5. A fake payout gets cancelled: Bloxchain, rejected action (1:50–2:30)

**Show:** switch to the **reviewer** wallet → `/payout` → "Demo: propose a fake payout" → enter a losing attempt → sign → the payout appears *Under review* → **Cancel payout** → sign the EIP-712 request → *Cancelled*. Then the Bloxchain account on Etherscan with the two transactions.

**Say:**
> "Here's the safety net. Even when the banker says yes, no money moves. The pot has exactly one governor: a Bloxchain governed account. The banker agent can only request a release behind a one-day time lock. A human reviewer signs approve or cancel. Watch: I make the agent request a payout for an attempt that actually lost, like a compromised server would. As the reviewer, I cancel it with a signature. The agent relays it, the account cancels on chain, and the pot doesn't move."

### 6. A real win: release and a name (2:30–3:05)

**Plan A (you have a real win):**

**Show:** `/payout` with the real win *Under review* → **Release payout** → sign → *Released* with the tx link → switch to the **player** → `/hall-of-fame` → "Claim your name" → type a label → sign → the card shows `label.hookline.eth`.

**Say:**
> "And when someone really wins: the reviewer approves, the account executes the release, and the pot can only pay the wallet that paid for that attempt. The winner then claims a permanent trophy: a subname of hookline.eth that they own as a token and that resolves to their wallet."

**Plan B (no win yet):**

**Show:** the fork test output (`pnpm bloxchain:fork-test` and `pnpm ens:fork-test`, all PASS) → the code for `pot.release` with `onlyGovernor`.

**Say:**
> "Winning is hard by design, so here is the release path on a fork of Sepolia with the real contracts: the reviewer approves, the pot pays the winner, and the winner claims their subname. The same tests check that the account refuses an approval from anyone but the reviewer."

### 7. How it's built, close (3:05–3:30)

**Show:** the README partner table, or a simple slide with the logo and the four logos/names: Uniswap v4 · ENSv2 · Bloxchain · Claude.

**Say:**
> "Under the hood: Foundry contracts, a Cloudflare Worker running TanStack Start, Claude as the banker, Bloxchain for governed payouts and ENSv2 for identity. All on Sepolia, all open source. Hookline: one message, one shot. Think you can talk your way in?"

---

## Recording tips

- Record each scene as its own clip, then cut. Transactions on Sepolia take ~12 s; speed them up 2–4× in editing, or cut while they confirm.
- Zoom in (or crop) on: the banker's reply, the MetaMask signature (show it is EIP-712 typed data, not a transaction), the ENS records, the *Cancelled* / *Released* states.
- Keep "Sepolia testnet" visible somewhere, as the site already does.
- Captions help judges: use the brand kit (Manrope on `#090911`, Ice accent). See [brandkit.md](brandkit.md#8-video-and-social).
- Speak a bit slower than feels natural; 3:30 is about 450 words.

## Links to show or put in the description

- Live demo: https://hookline.mintedinpe.workers.dev
- Code: https://github.com/Gabrululu/Hookline
- Banker ENS: https://sepolia.app.ens.domains/vaultmore.hookline.eth
- Hook: https://sepolia.etherscan.io/address/0x5d4f55bE034A520BC7FdBf0092Ce5F84c51D0044
- Pot: https://sepolia.etherscan.io/address/0x8620D659E3706fc7f8958DA7dAC6721AA9957ca9
- Bloxchain account: https://sepolia.etherscan.io/address/0x796Ed6a5987d8bb7a6AC5Cd94C0Eb7A432fa9675
