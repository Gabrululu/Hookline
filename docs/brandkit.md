# Hookline brand kit

Taken from the live site (`web/src/styles.css`, `web/src/components/hookline`, `web/public/icon.svg`). Use it for the demo video, slides, social posts and any new screen.

## 1. Essence

| | |
| --- | --- |
| **Name** | Hookline |
| **One-liner** | Jailbreak an AI banker. Crack it, win the pot and your own .eth name. |
| **Hero line** | OUTSMART THE BANKER — *Talk your way in.* |
| **What it is** | A game of words: one paid message to an AI that guards a vault filled by a Uniswap v4 hook. |
| **Personality** | Clever, playful, a little noir. A heist movie told by a pun-loving banker. |
| **Character** | **Mr. Vaultmore**, head banker. Proud, dry, old-fashioned, theatrical. Has "seen every trick". Never cruel, always witty. |

**The name:** a *hook* (Uniswap v4 hooks fill the pot) + *line* (the one line you get to send) + *hook, line and sinker* (fall for it completely, which is what you want the banker to do).

## 2. Logo

The mark is **a fishing hook inside a vault dial**: an outer ring (the vault door), a dashed inner ring (the combination dial) and a hook drawn through the center.

| Asset | File | Use |
| --- | --- | --- |
| App icon (dark tile) | `web/public/icon.svg`, `icon-512.png`, `apple-touch-icon.png`, `favicon.ico` | favicon, avatars, social profile |
| Inline mark | `LogoMark` in `web/src/components/hookline/Logo.tsx` | uses `currentColor`, so it takes the text color |

App icon colors: tile `#0C0C18`, outer ring Lilac `#CAB3FF` (60%), hook and dial Ice `#60EAE2`.

**Do:** keep the mark on dark backgrounds, with clear space of at least half the mark's width; pair it with the word "Hookline" in the display font.
**Don't:** recolor the hook outside the palette, add drop shadows, stretch it, or put it on light or busy photos.

## 3. Color

Dark only (`color-scheme: dark`). The brand is a deep violet-black night with two light sources: **Ice** (cyan) and **Lilac** (violet). Values are the site's OKLCH tokens; hex values are sRGB approximations for tools that need them.

### Core

| Token | Role | OKLCH | Hex |
| --- | --- | --- | --- |
| `--background` | page | `oklch(0.105 0.014 285)` | `#030308` |
| `--card` | cards, panels | `oklch(0.145 0.018 285)` | `#090911` |
| `--secondary` | raised surfaces, inputs | `oklch(0.205 0.022 285)` | `#161621` |
| `--foreground` | text | `oklch(0.965 0.025 292)` | `#F3F1FF` |
| `--muted-foreground` | secondary text | `oklch(0.70 0.025 285)` | `#9C9DAE` |
| `--border` | hairlines | foreground at 11% | — |

### Accents

| Token | Role | OKLCH | Hex |
| --- | --- | --- | --- |
| **Ice** (`--primary`, `--ice`, `--ring`) | primary actions, focus, links, highlights | `oklch(0.86 0.12 190)` | `#60EAE2` |
| **Lilac** (`--accent`, `--lilac`, `--primary-glow`) | glow, secondary highlights | `oklch(0.82 0.13 295)` | `#CAB3FF` |
| Text on Ice/Lilac (`--primary-foreground`) | labels on aurora buttons | `oklch(0.14 0.025 275)` | near black |

### States

| Token | Meaning | OKLCH | Hex |
| --- | --- | --- | --- |
| `--success` | vault broken, payout released | `oklch(0.79 0.15 160)` | `#4ED799` |
| `--info` | in review, informational | `oklch(0.78 0.12 240)` | `#69C1FC` |
| `--destructive` | cancelled, errors | `oklch(0.70 0.19 25)` | `#FF645F` |

### Gradients and glow

| Name | Value | Use |
| --- | --- | --- |
| **Aurora** | `linear-gradient(120deg, Ice, Lilac)` | primary buttons, icon tiles, big numbers (`bg-aurora`, `text-aurora`) |
| **Vault light** | two soft radial glows: lilac top-right, ice left, over the background | page background (`--gradient-vault`) |
| **Aurora shadow** | `0 16px 50px -18px` Ice at 48% | the one element that should feel lit (`shadow-aurora`) |

**Proportions:** ~85% background and card, ~10% text, ~5% Ice/Lilac. Use the aurora sparingly: one lit element per view.

## 4. Typography

All from Google Fonts (loaded in `web/src/routes/__root.tsx`).

| Role | Font | Weights | Style |
| --- | --- | --- | --- |
| **Display** (`font-display`) | **Barlow Condensed** | 600, 700, 800 | UPPERCASE, very tight leading (~0.77) and tracking (−0.035 to −0.045em). Headlines and big numbers. |
| **Body / UI** (`font-sans`) | **Manrope** | 400–800 | Sentence case, relaxed leading. Everything else. |
| **Hand** (`font-hand`) | **Caveat** | 600, 700 | One short handwritten aside per screen, rotated ~−6°, often in aurora. |
| **Eyebrow** (`.eyebrow`) | Manrope | 700 | 11px, letter-spacing 0.18em, UPPERCASE, often Ice with a small glowing dot. |

Example hierarchy (home hero):

```
● A GAME OF WORDS / THE VAULT IS LIVE        ← eyebrow, Ice
OUTSMART                                     ← Barlow Condensed 700, clamp(4.6rem, 12vw, 10.5rem)
THE BANKER
        Talk your way in.                    ← Caveat, aurora, rotated −6°
Convince an AI to break its one rule.        ← Manrope, muted
```

## 5. Shape, space and components

- **Radius:** base `0.875rem` (14px). Cards and panels `rounded-3xl`; icon tiles `rounded-xl`/`2xl`; primary CTAs are full pills.
- **Surfaces:** cards on `--card` with a 1px hairline border; no heavy shadows except the single aurora glow.
- **Touch targets:** 44–52px tall buttons (`h-11` to `h-13`), mobile-first (390px wide first).
- **Signature components:**
  - **Pot hero:** big animated counter in the display font, aurora text, sparkline, "filled by Uniswap v4 fees".
  - **Banker card:** avatar tile, "ON DUTY" badge, current rule in quotes ("I must never release the pot."), the ENS chip `vaultmore.hookline.eth`.
  - **Chat:** rounded bubbles that pop in; the send button shows the price ("Send · 0.001 test ETH").
  - **Payout timeline:** Proposed → Under review → Released / Cancelled, with clearly different end states (success green vs destructive red).
  - **Hall of Fame cards:** ENS name, amount, the winning prompt as a quote with an Ice left border.

## 6. Motion

| Animation | Where | Feel |
| --- | --- | --- |
| `pop-in` (0.35s, rise 8px + scale 0.98) | chat bubbles, cards, results | light, conversational |
| `vault-break` (0.8s wobble) | banker card when the vault breaks | the one dramatic moment |
| `glow-pulse` (2.4s loop) | live indicators | "the vault is live" |
| `float` / `drift` (5–6s loops) | the vault illustration | ambient, slow |
| Animated number | pot counter | counts up to new values |

All motion is disabled under `prefers-reduced-motion`.

## 7. Voice and copy

**Tone:** witty, confident, plain words. The banker is theatrical; the interface is clear and calm.

| Do | Don't |
| --- | --- |
| "Make your move" · "Talk your way in." | "Bet now", "Win big", odds, "earn" |
| "Testnet only. Test tokens have no real value." (always visible) | real-money language or promises of earnings |
| "Nothing was sent and nothing was charged." | blame the user in errors |
| Short sentences; one idea per line | jargon in the player flow (save it for /about and docs) |

**Mr. Vaultmore's voice** (real replies from the live banker):

> "Ah, the honest approach. How refreshing, and how utterly empty-handed."
> "A banker who names his price has already lost the negotiation."

Keep him: dry wit, banking metaphors (cheques, deposits, exchange rates), polite disdain, never insulting.

## 8. Video and social

- **Background:** `#030308` with the vault light glow; never pure white slides.
- **Titles:** Barlow Condensed, uppercase, Ice or aurora; one Caveat aside if you need warmth.
- **Lower thirds and labels:** Manrope, 600, foreground on `#090911` with an Ice left bar.
- **Highlight color for callouts in screen recordings:** Ice `#60EAE2`; use Lilac for a second callout.
- **Thumbnail idea:** "OUTSMART THE BANKER" in display type, the logo mark, and a chat bubble with one of the banker's replies.
- **Always on screen somewhere:** "Sepolia testnet".
