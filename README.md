# 📞 Cold Call Tracker

A lightweight cold-calling tracker — tag every call with an outcome, keep the full attempt
history per lead, and never lose a follow-up. Static site, no backend, no build step.
Runs on GitHub Pages.

## Outcomes

| Tag | Meaning | Auto follow-up |
|---|---|---|
| **Not Called** | Fresh lead, never dialled | — |
| **Not Picked Up** | Rang out / unreachable | — |
| **Busy / In a Meeting** | Picked up but can't talk | +1 day |
| **Voicemail** | Left a message | — |
| **Gatekeeper** | Blocked by reception/EA | +2 days |
| **Interested** | Real interest, keep working it | +2 days |
| **Follow Up** | Spoke, needs another touch | +3 days |
| **Meeting Booked** | Demo/meeting on the calendar | +3 days |
| **Not Interested** | Hard no | closes lead |
| **Wrong Number** | Bad data | closes lead |
| **Do Not Call** | Opted out — do not dial again | closes lead |

Every tag appends a timestamped entry to the lead's call history, so attempt #4 still
shows you what happened on attempts #1–3.

## What it does

- **Call mode** — one lead at a time, big tap-to-dial number, tag with keys `1`–`0`,
  `Enter` saves and jumps to the next lead in the queue.
- **Quick tag** — disposition straight from the table row, with undo.
- **Dashboard** — leads, calls today, connect rate, interested, meetings booked, follow-ups due.
- **Follow-ups** — date + time per lead, overdue shown in red; filter by overdue / today / this week.
- **CSV import with column mapping** — auto-detects your spreadsheet's headers and maps free-text
  statuses ("not picked up", "in a meeting", "NOT INTERESTED") onto the tags above. Unmapped
  columns are preserved in the lead's notes rather than dropped.
- **CSV export** — exports the current filtered view, including the full call log per lead.
- **JSON backup / restore**, light + dark theme, works on mobile.

## Data

Everything is stored in your browser's `localStorage` on the device you use it on — nothing
is uploaded anywhere. That means:

- Clearing site data wipes it → take a **JSON backup** (⋯ menu) periodically.
- It does not sync between your laptop and your phone. Export CSV / JSON to move data across.

## Import from Google Sheets

1. In your sheet: **File → Download → Comma-separated values (.csv)**
2. In the tracker: **Import CSV** (or just drag the file onto the page)
3. Check the auto-detected column mapping, adjust anything wrong, hit Import.

`sample-leads.csv` in this repo shows a format that maps cleanly.

## Keyboard shortcuts

| Key | Action |
|---|---|
| `/` | Focus search |
| `C` | Enter call mode |
| `N` | New lead |
| `1`–`0` | Tag outcome (in call mode / lead drawer) |
| `Enter` | Save call & next (call mode) |
| `Esc` | Close panel / exit call mode |

## Running locally

No dependencies, no build:

```bash
python3 -m http.server 8000
# open http://localhost:8000
```

## Deploying

Pushed to the `main` branch and served by GitHub Pages from the repo root.
Any push to `main` redeploys within a minute.
