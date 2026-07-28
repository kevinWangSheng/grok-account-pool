# M11-T10 evidence index — Dashboard information hierarchy

Task: [M11-T10](../../tasks/M11-T10-dashboard-information-hierarchy.md). Design evidence plus the
P1 observation. No implementation has run; no verification case has passed.

## Status of this directory

| Artifact | State |
| --- | --- |
| Design reference (`design/`) | present — owner-reviewed 2026-07-24 |
| P1 bucket observation | **collected 2026-07-28** — [`p1-bucket-observation.md`](p1-bucket-observation.md); hourly buckets available, task is `ready` |
| Batch 1–5 command output | not collected |
| Baseline recapture | not collected |
| Human visual review | not collected |

## Design reference

`design/dashboard-spike.html` is a self-contained, dependency-free page that was reviewed and accepted
by the owner on 2026-07-24. Open it directly in a browser; it simulates a 3s poll.

**Its behaviour is normative for M11-T10. Its fixture values are not** — every number, account name and
request row in it is invented for the demo.

| File | What it shows |
| --- | --- |
| `design/dashboard-spike.html` | the full interaction, including all three motion layers |
| `design/spike-dark-1600.png` | dark, 1600×900, live state |
| `design/spike-light-1600.png` | light, 1600×900, live state |
| `design/spike-dark-1280-paged.png` | dark, 1280×800, **page 2** — live suspended, buffered-arrivals pill |

Screenshots cannot carry the motion layer. Read the HTML for anything about movement.

### What to take from the reference

- **Tier structure.** Attention band (present only when needed) → one display-scale value plus one
  full-width chart → dense accounts table → request log. Nothing else competes for attention.
- **Accounts table.** One row per account answering quota, pace, credits, reset, load, 24h trend,
  error rate and state. The bullet bar's vertical marker is pace ("where the schedule says you should
  be now"); it replaces the former three lines of pace prose. An account with no observed quota window
  renders a hatched track, never an empty bar.
- **Log grid.** Constant row height; column widths by role; primary columns at normal weight and
  secondary columns dimmed and smaller; failed rows carry a left rule.
- **Pagination.** Page size fits available height by default. Page 1 is live; any other page suspends
  the stream, says so, and accumulates arrivals as a count.
- **Motion.** L1 value count-up; L2 change flash and new-row entry with a 2s marker; L3 breathing sync
  dot, sliding series, visible poll sweep. Only `opacity` / `transform` / `color` are animated.

### What the reference does not cover

- **390px.** The spike is desktop-only. Decision D3 (card-list degradation) is written in the task and
  has no visual reference; it is designed during batch 5.
- **Empty, error and disconnected states.** The spike always has data.
- **Real bucket granularity.** The chart draws 24 buckets by assumption; see P1.

### Known defects in the reference, to fix during implementation

1. The log grid leaves under one row of dead space at the bottom (auto page-size rounding remainder).
2. The error-rate dashed line crosses the request-volume line when volume swings; with real data it may
   need to become a separate thin band below the plot.
3. The attention band and the accounts table state the same facts twice. The band should carry only
   what needs operator action — self-healing states (cooling down, draining) belong to the table alone.

### Two traps found while building the reference

- **`ch` resolves against the container font, not the cell font.** The grid container is 13px sans
  while the cells are mono, so `ch`-based column widths came out narrower than expected and truncated
  the `TRIES` / `DURATION` headers on the first attempt. Size against the header text, not the data.
- **A fixed-width inline chart bursts its cell on narrow viewports.** It needs `min-width: 0`,
  `flex: 1 1 auto` and `preserveAspectRatio="none"`; use `vector-effect="non-scaling-stroke"` so a
  non-uniformly scaled chart keeps its stroke width.

## P1 — resolved 2026-07-28

Full record: [`p1-bucket-observation.md`](p1-bucket-observation.md).

Both servers resolve `timeframe: '1d'` to `bucketSeconds: 3600`, `bucketCount: 24`, with all four
`trends` series 24 entries long. The chart renders 24 hourly buckets; risk R2 did not materialise
and **M08 is not changed by this task**.

Three things the observation adds that the design reference does not carry:

- the snapshot field is `timeframe.bucketSeconds`, not `window.bucketSeconds`;
- the window end is floored to the last complete UTC hour, so the rightmost bucket trails
  wall-clock by up to 59 minutes and does not move on a 5s poll;
- the product server is an all-zero-requests / all-null-errorRate-and-latency pool — the case
  that forces zero and unknown to render differently, which the spike never shows.
