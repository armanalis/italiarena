# Italiarena

Italiarena is a language-learning game: live 1v1 quiz matches plus daily word games, in Italian, German, English, Spanish, Danish and French.

I moved to Turin as an international student and Italian was the hardest part — every app I tried felt like homework, so I stopped using them. Italiarena is the practice I actually wanted: quick, competitive matches instead of flashcards. It's for anyone landing in Italy and needing to pick up the language fast.

**[Play the live app →](https://italiarena.com)**

---

## Always open source

Italiarena is open source because learning tools are better when people can inspect the product, fix rough edges, and improve the experience together. Contributions are welcome.

The project is licensed under [MIT](LICENSE). If you want to contribute, start with [CONTRIBUTING.md](CONTRIBUTING.md), open an issue, or send a focused pull request.

The **hosted backend and question database are not part of this repository**. That keeps the live game fair and protects the content behind the product. You can still contribute meaningfully to the app layer — UI, accessibility, match flow, settings, statistics, and client-side behavior.

---

## What makes it different

| Idea | How it shows up in the app |
| --- | --- |
| **Short, focused matches** | Ten timed questions per round — grammar, vocabulary, fill-in-the-blank, and idioms |
| **Real opponents** | Matchmaking pairs players by language and level (CEFR A1–C2, with in-between steps like A2-B1) |
| **No dead waiting** | Play an Easy, Medium or Hard bot for an instant match, or search for a human opponent; guests can play without an account |
| **Speed matters** | Faster correct answers score more; a tie after 10 questions goes to one sudden-death round |
| **Daily games** | Wordle, Word Wheel (a clue for every letter, Normal or Hard mode) and timed Sprints: articles (der·die·das, il·lo·la …), Italian un·uno·una, and prepositions. One scored round a day per level, with past days in an archive |
| **Picture Duel** | A chess-clock duel against a friend: name the picture to pass the clock; hard mode wants the article too |
| **Streaks** | A daily streak for the Arena, Wordle and Word Wheel |
| **Learn from mistakes** | Post-match review, mistakes that come back on spaced review days until they stick, 🔊 pronunciation, and optional AI-generated explanations (Groq) |
| **Friends** | Friend requests, challenge links and codes, rematches, last seen, and today's scores side by side (scores only, never answers) |
| **Community quality control** | Players can report bad questions; admins review a flagged/submission queue |
| **Push reminders** | Opt-in web push at the player's chosen hour: a streak at risk, reviews due, or a daily match (cron + service worker) |
| **Works like an app on your phone** | Add to home screen on iOS and Android for a full-screen experience |

Learning languages: **Italian, German, English, Spanish, Danish** and **French** (switch from the header; each language keeps its own level).
Interface languages: **English, Turkish, Italian, German** and **French**. When the interface and the learning language match, Word Wheel clues are definitions instead of translations.

---

## How it's built

- Idea, game design and every product decision are mine.
- Every change runs through lint, type checks, unit tests and SQL tests before it can reach production, and a smoke test checks the live site after each deploy.
- Database migrations apply automatically once the SQL tests pass: additive ones before the new code ships, restrictive ones (revoking access, dropping columns) only after it is live.
- Data access is locked down in Postgres itself: row-level security, column-level grants, and game logic in server-side functions, so the browser never sees an answer before it is played.
- Questions, answers and clues were created with the help of AI (Claude), then checked by build scripts for duplicates and answer leaks.

---

## Architecture

Next.js (App Router) on Vercel, backed by Supabase (Postgres + Auth + Realtime). No separate game server — a `game_sessions` row **is** the match state, and both players' browsers just stay in sync with that row.

```
app/            Routes, layouts, server actions — auth, matchmaking, admin
components/     UI by feature: match, matchmaking, dashboard, statistics, admin, settings
hooks/          useGameLoop (pacing) + useServerMatchSync (staying in sync)
lib/            Scoring, match-sync protocol, game rules, translations, AI explanations, auth
store/          Zustand store — all in-match state
utils/          Supabase clients (browser, server, proxy)
public/         Static assets, PWA icons, sound effects
```

Schema and migrations live outside this repo ([`supabase/README.md`](supabase/README.md)); the sync protocol that talks to them is fully readable in `lib/match-sync-client.ts` and `hooks/useServerMatchSync.ts`.

**How a match stays in sync, briefly:**

- One player's browser is the *sync leader* and writes "start round N" to the session row; both clients only trust what they read back from the database.
- State reaches the other player three ways at once — a realtime broadcast (fastest), a DB-change subscription that triggers an instant poll, and a 1.5-second poll as a fallback. Any one dropping a message just costs a poll cycle, not a stuck match.
- Round timing is stamped by Postgres, not either device — clients estimate their clock offset once at match start, so skewed phone clocks still flip screens at the same instant and scoring stays fair.
- Answers and scores are computed by RPCs on the server, not trusted from the client — a tampered client can't write a fake score or the opponent's answer.
- Server actions were pulled out of this hot path on purpose: one browser tab runs them in a single serial queue, so a slow one (like a report submit) used to stall the next round for minutes. Everything latency-sensitive now goes browser → Supabase directly.
- Tied after 10 questions → one sudden-death question, same sync mechanism.

---

## Development

### Prerequisites

- Node.js 22+
- npm

### Setup

```bash
git clone https://github.com/armanalis/italiarena.git
cd italiarena
npm install
```

Create `.env.local` from the example:

```bash
cp .env.example .env.local
```

Fill in the Supabase values for a project you are authorized to use. For most contributions, pointing at the hosted demo backend is enough to work on UI and client behavior — ask in an issue if you are unsure.

### Run locally

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

### Useful commands

```bash
npm run build              # production build (runs lint and test:unit first; a failure stops the deploy)
npm run lint               # ESLint
npm run audit:questions    # sanity-check the question bank for data issues
npm test                   # every test: scripts/test-*.ts, then the SQL suite
npm run test:sql           # SQL suite only (needs the private supabase/migrations and test files)
```

---

## Tech stack

| Layer | Choice |
| --- | --- |
| Framework | [Next.js](https://nextjs.org/) 16 (App Router, Server Actions) + React 19 |
| Backend | [Supabase](https://supabase.com/) — Postgres, Auth, Realtime, RPC functions |
| Client state | [Zustand](https://github.com/pmndrs/zustand) |
| UI | Tailwind CSS + [shadcn/ui](https://ui.shadcn.com/) on [Radix](https://www.radix-ui.com/) primitives |
| AI explanations | [Groq](https://groq.com/) (`openai/gpt-oss-120b`) for optional post-match answer explanations |
| Push notifications | Web Push (`web-push`) + a Vercel Cron job for the daily reminder |
| Hosting | [Vercel](https://vercel.com/) |
| CI/CD | GitHub Actions (lint, types, unit tests, post-deploy smoke test) + Vercel Git deploys |

---

## Deployment

The app is deployed on [Vercel](https://vercel.com/) at [italiarena.com](https://italiarena.com). Set `NEXT_PUBLIC_SITE_URL` to `https://italiarena.com`, plus `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` in the project environment. In Supabase → Authentication → URL configuration, set **Site URL** to `https://italiarena.com`, add `https://italiarena.com/auth/callback`, `https://italiarena.com/auth/confirm`, `https://italiarena.com/auth/confirm/pending`, and `https://italiarena.com/onboarding` to **Redirect URLs** (or use `https://italiarena.com/**`), and remove any old `language-quiz-one.vercel.app` entries.

For **local development**, set `NEXT_PUBLIC_SITE_URL=http://localhost:3000` in `.env.local` and add these to Supabase **Redirect URLs** as well: `http://localhost:3000/**` (or at minimum `http://localhost:3000/auth/callback`, `http://localhost:3000/auth/confirm`, and `http://localhost:3000/auth/confirm/pending`).

### Google sign-in (trusted domain)

The default Supabase OAuth hop uses a random project host (`https://<project-ref>.supabase.co/auth/v1/authorize`). Google then shows that URL as “Continue to …supabase.co”, which looks untrusted.

**What the app does:** If `NEXT_PUBLIC_GOOGLE_CLIENT_ID` is set, login uses [Google Identity Services](https://developers.google.com/identity/gsi/web) on `italiarena.com`. Google’s popup stays associated with this site; the ID token is sent to Supabase in the background. Users never see the random `*.supabase.co` URL.

1. Copy the **Web** client ID from Google Cloud → **APIs & Services** → **Credentials** (same ID as Supabase → **Authentication** → **Providers** → **Google**).
2. Set `NEXT_PUBLIC_GOOGLE_CLIENT_ID` in `.env.local` and in Vercel.
3. In that OAuth client, under **Authorized JavaScript origins**, add:
   - `https://italiarena.com`
   - `https://www.italiarena.com`
   - `http://localhost:3000`
4. Keep the existing **Authorized redirect URI** `https://<project-ref>.supabase.co/auth/v1/callback` as a fallback. After a vanity/custom domain is live, add that host’s `/auth/v1/callback` too.
5. In Google Auth Platform → **Branding**, set the app name to **Italiarena**, add the logo, privacy policy (`https://italiarena.com/privacy`), and terms. Verify the domain in Search Console so Google shows the brand instead of an unverified warning.

**Branded Supabase API host (optional, dashboard/CLI — not app code):**

- **Vanity subdomain** (free on a paid Supabase plan): `italiarena.supabase.co`. Activate with the [Supabase CLI](https://supabase.com/docs/guides/platform/custom-domains#vanity-subdomains), then set `NEXT_PUBLIC_SUPABASE_URL=https://italiarena.supabase.co`.
- **Custom domain** (what larger products usually ship, paid add-on): `auth.italiarena.com` or `api.italiarena.com` via a CNAME. Google then shows “Continue to auth.italiarena.com”. See [Custom Domains](https://supabase.com/docs/guides/platform/custom-domains).

You can use either a vanity subdomain or a custom domain, not both. The original `*.supabase.co` project URL keeps working after you activate one.

### Auth emails (custom sender + templates)

Supabase’s built-in mailer sends from “Supabase Auth” and is rate-limited. For production, configure your own provider:

1. **SMTP** — Supabase → **Authentication** → **SMTP Settings** → enable custom SMTP.
   - **Sender email:** `support@italiarena.com`
   - **Sender name:** `Italiarena`
   - **Host / port / credentials:** from your provider (Resend, Google Workspace, Postmark, SendGrid, etc.)
   - Verify **SPF**, **DKIM**, and **DMARC** for `italiarena.com` in your provider’s DNS settings so messages land in the inbox.
2. **Templates** — Supabase → **Authentication** → **Email Templates**. The branded HTML for the six templates is kept in the Supabase dashboard, not in this repository. Suggested subjects:
   - Confirm signup — `Confirm your Italiarena account`
   - Invite user — `You're invited to Italiarena`
   - Magic link or OTP — `Sign in to Italiarena`
   - Change email address — `Confirm your new Italiarena email`
   - Reset password — `Reset your Italiarena password`
   - Reauthentication — `Your Italiarena verification code`
   Link-based templates should point to `{{ .RedirectTo }}auth/confirm/pending?token_hash={{ .TokenHash }}&type=…&next=/onboarding` (use `signup` for Confirm signup; for recovery use `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery&next=/login/reset-password`). `RedirectTo` is the signup origin (`http://localhost:3000/` locally or `https://italiarena.com/` in production). Inbox scanners are redirected to a confirmation button page before the one-time token is used.
3. After saving, send a test signup or password reset to confirm the sender shows as **Italiarena** / `support@italiarena.com` and links open `/auth/confirm/pending` (then continue via the button).
4. **Password reset timing** — Supabase → **Authentication** → **Providers / Email** (and **Sessions**): set **OTP / email link expiry** to at least `3600` seconds (1 hour), and **JWT expiry** to at least `3600`. The app also refreshes the recovery session while the user is on `/login/reset-password` so they have at least ~5 minutes to submit a new password.

Optional features (for example Ask AI) may require additional keys configured only on the hosted instance.

---

## Contributing

Contributions are welcome. Please read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.

Good first areas: mobile layout, accessibility, copy, match UX, statistics views, and bug fixes in the client.

---

## License

See [LICENSE](LICENSE).
