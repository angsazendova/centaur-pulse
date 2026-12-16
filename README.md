# Centaur Pulse

**Positioning Radar** shows where established public traders disagree with the rest of the crowd. Compare the two cohorts, open an asset’s positioning and trade list, and follow the evidence back to its original post. Built for the [Centaur Builder Challenge](https://www.centaur.io/campaigns/builder-challenge).

![Centaur Pulse Positioning Radar showing live divergence signals, positioning shifts, and the open trade drilldown](docs/positioning-radar.png)

## Start locally in under 10 minutes

1. Install **Node.js 22+** and clone this repository. There are no npm dependencies.
2. Verify your account email, create a free key in [Centaur API Keys](https://app.centaur.io/settings/api-keys), then provide it on the server. You can export `CENTAUR_API_KEY` in your shell or copy `.env.example` to `.env` and set `CENTAUR_API_KEY` there. Never put the key in browser code, git, or a public build variable.
3. Run `npm start`, then open [localhost:3000](http://localhost:3000). Set `PORT` to use a different port. With no key, the app shows **API key missing** rather than sample data. Run `npm test` for the proxy contract tests.

Click an asset in **Smart money vs. crowd** or **Positioning shifts** to inspect its open book and filter the source feed to that asset. **Show all activity** clears the feed filter. Use 1D, 7D, or 30D to change the shift window. The dashboard refreshes every 60 seconds while visible, and the proxy shares matching reads for 45 seconds.

Deploy as a single Node process with the same start command, `PORT` and server-side key. The server serves both the frontend and same-origin reads. It does not accept arbitrary upstream URLs.

## GitHub Pages (static mode)

The workflow builds a static site from a compact Centaur snapshot. The browser checks for updated snapshots every minute and displays their age; it never calls Centaur or receives a key. GitHub schedules builds every 15 minutes, but starts can be delayed.

1. In GitHub, **Settings → Pages → Source → GitHub Actions**.
2. In **Settings → Secrets and variables → Actions**, set a repository secret named `CENTAUR_API_KEY` to enable recurring fresh snapshots.
3. Push to `main` or run **Deploy Centaur Pulse** manually in Actions. Without the secret, the Pages build deploys the checked-in snapshot instead and its actual age remains visible.

To refresh or preview the static build locally: run `node --env-file-if-exists=.env scripts/snapshot.mjs` with the key to update `public/data/snapshot.json` (or skip this to use the existing snapshot). Run `node scripts/snapshot.mjs --stage` to write the static site to `dist/`. Serve `dist/` over HTTP, for example with `python3 -m http.server 4173 --directory dist`. The standalone snapshot script also supports Node.js 20 when the key is already exported.

## Centaur API reads

The [v2 API](https://docs.centaur.io/api-reference/overview) uses `https://api.centaur.io/v2` and a server-side `x-api-key` header. All reads consume free-tier API quota, never paid x402 calls.

| Endpoint | What Pulse shows |
| --- | --- |
| `GET /signals/smart-money` | Opposing net positioning for Centaur’s leaders and asset specialists versus other eligible traders. The gap is in percentage points. |
| `GET /signals/trending` | Change in net trader count for a 1, 7, or 30 day window. |
| `GET /traders/rankings` | Win rate evaluated 30 days after entry, with a minimum of 10 scored positions; not a trailing 30-day win rate. |
| `GET /assets`, `GET /traders` | Resolve IDs in the other responses to display names and symbols. |
| `GET /assets/positioning`, `GET /positions/open` | Current aggregate counts and a sample of recent open trades, with mark-to-market returns when available. |
| `GET /feed` | Recent source-linked trade events and views. A view expresses an opinion; it does not open a position. |

The public snapshot contains only display fields: Centaur-derived metrics, labels, event classifications and source links. Original post bodies, attachments, upstream responses and secrets are excluded. Availability and coverage depend on Centaur; the signals are public social positioning, not investment advice.
