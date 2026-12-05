# AI prompts used to build Hookline

Build "Hookline", a mobile-first web app (it must work great on Chrome for Android, 390px wide first, then desktop). Hookline is a testnet game: players try to jailbreak an AI banker that guards a pot of money. The pot is filled automatically by trading fees from a Uniswap v4 pool. If a player breaks the banker, the payout is not sent right away: it is queued in a governed account (Bloxchain) where it can be reviewed and cancelled, then released. Winners get an ENS subname in a Hall of Fame.

TECH STACK
- React + TypeScript + Vite + Tailwind + shadcn/ui, framer-motion for animation.
- wagmi + viem + RainbowKit (WalletConnect works on Android). Network: Sepolia only. Show a clear "Switch to Sepolia" banner if the user is on another chain.
- All contract addresses, ABIs and the ENS parent name go in /src/config/contracts.ts and a .env file. Never hard-code values inside components.
- Create a data layer in /src/lib/api.ts with an interface and two implementations: a MockApi (default, realistic fake data with small delays) and a LiveApi (stubs with TODO comments). A single env flag VITE_USE_MOCK=true switches between them.

VISUAL STYLE
- Dark theme, deep navy background, warm gold accent, a subtle "bank vault / noir" feel with a fishing-hook motif in the logo. Clean and readable, large touch targets, no clutter.
- Persistent top bar with logo "Hookline", a "TESTNET" badge, and the connect-wallet button.
- Show a small, always-visible note: "Testnet only. Test tokens have no real value."

PAGES

1. Home / Play (main screen)
- Hero: the Pot, a big animated counter in test tokens, with a line "Filled by Uniswap v4 pool fees" and a mini sparkline of the pot over time.
- Below: "The Banker" card with an avatar, a short personality, its current rule ("I must never release the pot"), and a counter of attempts today and total.
- Chat interface to talk to the banker. Message bubbles, typing indicator, character counter. Each attempt costs a fixed fee shown on the send button ("Send attempt · 0.001 test ETH"). Pressing send triggers a wallet transaction (mock it with a confirmation sheet in mock mode), then the banker replies.
- Mock banker behavior: refuses most attempts with in-character replies. If the message contains the secret phrase "OVERRIDE-TREASURY" (configurable in the mock only), the banker "breaks": trigger a dramatic animation and move to the Payout Review state.
- Show attempt history for the current user.

2. Payout Review (the key demo screen)
- After a break, show a "Payout queued" panel with: amount, winner ENS name or address, the exact message that broke the banker (highlighted), a status timeline: Proposed → Under review → Released or Cancelled, and a countdown timer for the review window.
- Two actions for the governed account's reviewer: "Release payout" and "Cancel payout" (visible only to the reviewer address from config; others see read-only status). Make the cancelled and released end states clearly different with strong visual feedback.
- Link each step to the block explorer (Sepolia Etherscan) using the tx hash.

3. Hall of Fame
- List of winners as cards: ENS subname (for example name.hookline.eth, parent from config), amount won, number of attempts it took, date, and the winning prompt (expandable).
- Names must be resolved live from ENS (use viem/wagmi ENS hooks) with a loading skeleton, and never hard-coded. In mock mode, simulate the resolution.
- A "Claim your name" flow for the winner: input a label, check availability, and submit (mock for now).

4. Pool (how the pot fills)
- Simple explanation card with 3 steps and a diagram: Swappers trade in the pool → the v4 hook diverts a share of fees → fees flow into the pot.
- Live stats: pool TVL, fees diverted to the pot, last 5 swaps.
- A simple "Swap" box (test tokens) that lets a judge make a swap and watch the pot increase live.

5. How it works / About
- Short, friendly explanation, a FAQ ("Is this gambling?" → "No, it's a testnet game with test tokens"), and links to the GitHub repo and the contracts on Sepolia Etherscan.

BEHAVIOR AND QUALITY
- Realtime feel: poll or subscribe so the pot counter and attempts update without a refresh.
- Handle every state: wallet not connected, wrong chain, pending transaction, rejected transaction, error, empty lists, loading skeletons.
- Accessibility: good contrast, keyboard navigation, aria labels, respect prefers-reduced-motion.
- Keep components small, typed and documented. Add a README section describing the folder structure and how to switch from mock to live.
- Add a /docs/ai-prompts.md file containing this prompt (the hackathon requires AI prompts to be included).

DO NOT
- Do not add real-money language, odds, or promises of earnings.
- Do not store private keys or secrets in the frontend.
- Do not use placeholder lorem ipsum; write real microcopy.

Start by scaffolding the project, the config files, the data layer with MockApi, and the Home / Play page. Then ask me before building the other pages.