# RAREVO CRM

A multi-business lead CRM for RAREVO clients. It has Excel-style sheets, a master sheet and follow-up reminders. It also has two read-only connections:

- **Rarevo WhatsApp:** your WhatsApp automation platform.
- **Meta:** ad spend, and leads from Facebook and Instagram lead forms.

There are no npm packages to install. You only need Node 18 or newer, or Docker.

## v8.1: Employee access
Go to **Permissions & access → Employee access** and pick one employee. On one screen you choose:
- **What they can do:** add, edit, delete, bulk update, assign, import or export leads, plus appointment, conversion, finance, commission, follow-up and report rights. Each switch can go back to the role default.
- **Sheets:** No access, View or Edit for each sheet.
- **Columns:** Hidden, View or Edit for every column of every sheet. "Set all columns" changes a whole sheet at once.

Save sends everything in one call: `PUT /api/businesses/:id/employee-access` with `{ uid, perms, sheets, cols }`. The change is audited.

The server now enforces these for every request:
- add (`POST /rows`, `/rows/bulk`)
- edit (`PUT /rows/:id`, `/rows/cells`, batch)
- delete (`DELETE /rows/:id`, batch delete)
- bulk update and assign
- import (sheet sync)

Hidden columns are never sent to the employee. View-only columns refuse edits. With **Edit leads** turned off, the employee can still schedule follow-ups and set the client budget, if those switches are on. The buttons in the app follow the same rights.
Tests: v8 business logic now 66 passed, including hidden and view-only columns, edit off, and delete on.

## v8.0: permissions, appointments, conversions and commission

### What's new
- **Permissions & access** (People → Permissions & access). It has three tabs:
  - **Roles:** every action can be switched on or off per role (manager, team member, viewer).
  - **People:** per-person overrides (Role default / Allow / Deny).
  - **Sheets & fields:** shortcuts to the existing column and sheet access.

  The server checks every rule. Viewers can never be given write actions. Business admins always have full access. The RAREVO admin can take two rights away from a business admin: commission settings and commission approval or payment.
- **Business configuration** (Management → Business configuration). This holds:
  - The appointment status, outcome, meeting type, conversion type, lost reason and follow-up type lists.
  - The commission policy and notification switches.
  - A reset-to-defaults button.
- **Client budget** (`budget`) is a new lead field and grid column. It stays separate from the final deal value and is never reported as revenue.
- **Appointments** (CRM → Appointments):
  - A lead can have several appointments. Each records Appointed by, type, location, status, outcome and notes.
  - Rescheduling keeps the history. Changing "Appointed by" needs a reason and is audited.
  - The page has List and Calendar views. You arrange appointments from the record panel.
- **Conversions** (record panel → Mark converted):
  - The final deal value and the conversion POC are required.
  - A lead can have only one active conversion.
  - Corrections need a reason and recalculate with the original rate snapshot.
  - A reversal needs a reason and marks the commission as Reversed, kept in history.
- **Commission is calculated only on the server:**
  - The default is 10% of the final deal value: 30% to the appointment POC and 70% to the conversion POC. The two shares always total 100.
  - If the same person arranged and converted, they get one combined line.
  - If there is no appointment POC, the conversion POC gets 100%. This is configurable.
  - Each commission keeps a snapshot of the rate and split. Later setting changes never alter existing commission.
  - Statuses: Draft, Pending approval, Approved, Partially paid, Paid, Rejected, Reversed. Payments are recorded with a reference and partial payments are allowed. Overpayment is refused.
- **Commissions page** (Finance → Commissions):
  - KPIs: pending, approved-not-paid and paid.
  - A financial summary from `/finance`: deal value, client budget labelled as pipeline, appointment and conversion commission, outstanding, rejected and reversed.
  - Approve, reject, pay, history and CSV export.
  - Team members see only their own share.
- **POC performance** (Performance → POC performance). Each person is measured in three roles:
  - **Assigned:** leads, active, converted.
  - **Appointment:** arranged, completed, attendance, appointment-to-conversion.
  - **Conversion:** closed, conversion rate, deal value.

  Follow-up completion and commission (appointment, conversion, combined) are also shown. Every rate shows its numerator and denominator, for example `42.9% (3/7)`. Each figure uses the correct date basis, which is stated on the page. Export is available.
- **Master sheet:**
  - New read-only columns: Appointed by, Appointment, Appointment status, Converted by, Final deal value, Commission, Commission status. Finance columns are hidden without permission.
  - **Saved views:** All, My leads, Unassigned, Appointments, Converted, Lost, Pending follow-ups, Pending commission, Paid commission, plus custom views that managers can share with roles.
  - **Group by** summary.
- **Follow-up records:**
  - Every "Next follow-up" on a lead now creates one follow-up record. Changing it reschedules that record and keeps history; clearing it cancels the record; Done completes it.
  - The record panel shows the follow-up history.
  - The follow-ups page has a **Calendar** view.
- **Audit:** appointments, attribution changes, conversions, corrections, reversals, commission approval, rejection and payments, permission changes and configuration changes are all written to the activity log, with reasons.
- **Sidebar groups:** Workspace · CRM (incl. Appointments) · People · Performance · Finance · Integrations · Management · Administration. The v7.3 design is unchanged.

### Permission matrix (defaults)
| Action | Manager | Team member | Viewer |
|---|:-:|:-:|:-:|
| Add / edit leads | ✓ | ✓ | – |
| Delete, bulk update, assign, import | ✓ | – | – |
| Export leads | ✓ | ✓ | – |
| Arrange / edit appointments | ✓ | ✓ | – |
| Change "Appointed by" | ✓ | – | – |
| Mark converted | ✓ | ✓ | – |
| Change "Converted by" | ✓ | – | – |
| Reverse a conversion | – | – | – |
| View / edit client budget | ✓ / ✓ | ✓ / ✓ | – |
| View / edit final deal value | ✓ / – | – / – | – |
| View own commission | ✓ | ✓ | – |
| View all commission, approve, pay, export | – | – | – |
| Schedule follow-ups / cancel | ✓ / ✓ | ✓ / – | – |
| View reports / export reports | ✓ / ✓ | ✓ / – | ✓ / – |
| Own / all POC performance | ✓ / ✓ | ✓ / – | – |

Business admins and RAREVO admins get everything. The RAREVO admin can switch off commission approval and payment for a business admin, and decides whether a business admin may edit commission settings (off by default). Every cell above can be changed per business and per person.

### New API endpoints
- **Global defaults (system admin only):** `GET/PUT /api/cfg`.
- **Business configuration:** `PUT /api/businesses/:id/cfg` takes lists, commission, notify, `reset`, and `ownerCan` (super only).
- **Permissions:** `PUT /api/businesses/:id/perms` takes `{ role: {manager|staff|viewer: {key: bool}}, user: {userId: {key: bool}} }`.
- **Appointments:** `POST /api/appts` and `PUT /api/appts/:id`.
- **Conversions:** `POST /api/convs`, `PUT /api/convs/:id` (correction, reason required) and `POST /api/convs/:id/reverse`.
- **Commission:** `POST /api/comms/:id/approve`, `/reject` and `/pay`.
- **Follow-ups:**
  - `GET /api/businesses/:id/fus?status=`
  - `POST /api/fus`
  - `PUT /api/fus/:id`
  - `POST /api/fus/:id/complete`, which can take `next`
  - `POST /api/fus/:id/cancel`
- **Saved views:** `PUT /api/businesses/:id/views`.
- **Performance:** `GET /api/businesses/:id/perf?from=&to=`.
- **Finance:** `GET /api/businesses/:id/finance?from=&to=`.
- **Changed endpoints:**
  - `/api/bootstrap` now also returns `appts`, `convs`, `comms` (masked per person), `fus`, `can`, `cfg` and `actions`.
  - `GET /api/rows/:id` returns `v8` (that lead's appointments, conversions, commission and follow-ups).

### Database migration
There are no schema changes to run: new collections (`appts`, `convs`, `comms`, `fus`, `cfg`) live in the same store.

**Node server:** on the first start of v8, if `db.ver < 8`, the server copies `data/db.json` to `data/db.backup-before-v8-<time>.json`. It then creates follow-up records for existing open next follow-ups and sets `db.ver = 8`. Running it again is safe. No appointment, conversion or commission history is invented for old leads. Old "Won" leads with a sale price stay as they are and have no commission until someone records a conversion.

**Cloudflare:** download a backup (profile menu → Backup & restore) before deploying. The same in-memory migration runs on first load.

### Upgrade
1. Back up `data/` (the Node server also does this automatically).
2. Replace the files and restart: `node server/server.js`, Docker, or `wrangler deploy`.
3. Sign in as the RAREVO admin. Check each business's **Business configuration**: commission rate and split, and whether the business admin may change them.
4. Optionally adjust **Permissions & access** per business.

### Tests (run on throw-away data: `bash tests/run.sh`)
- API: 60 passed.
- **v8 business logic: 58 passed.** Covers:
  - Commission maths: ₹1,00,000 → ₹10,000, split ₹3,000 / ₹7,000. The same person gets one ₹12,000 line at 12%. With no appointment, 100% goes to the converter.
  - Snapshots survive rate changes.
  - Duplicate conversion is blocked.
  - Approval before payment, partial and full payment, overpayment refused.
  - Reversal, then re-conversion.
  - Role defaults, user overrides, and viewers never getting write actions.
  - Budget and deal-value masking.
  - Follow-up create, reschedule, complete and next.
  - Performance and finance figures, the audit trail, and business isolation.
- Cloudflare Worker: 11 passed.
- Browser UI: 53 passed. Includes arranging an appointment, converting with a commission preview, approving, and every new page rendering.

### Known limitations
- Notification switches are saved but only the existing in-app follow-up reminders are delivered. There is no email or push for appointments or commission yet.
- New column types (currency, %, URL, user, formula) are not added yet. Client budget is a built-in number column; the derived master columns are read-only.
- Hidden finance fields are removed from bootstrap and row reads. Other row-returning endpoints (cell edits, bulk updates) also mask them through the same column mask.
- On Cloudflare, appointments, conversions and commission are stored in the metadata blob, not one row per record. This is fine for thousands of conversions but not hundreds of thousands.
- The 100k-row bootstrap is about 1.7–2.0 s on the Node server; there is still no server-side paging.

## v7.3 — icons and logos
- **New navigation icon set:** one outline family on a 24px grid with rounded ends (Overview, Businesses, Master sheet, Sheets, Follow-ups, Users, Team, WhatsApp, Website, Meta, Email, Live sync, Reports, Automation, Activity, Sync history, Help, Settings). The active item sits in a solid accent tile. Sidebar groups are separated by spacing instead of lines, like the reference.
- **New RAREVO logo mark** (a geometric R on an accent tile), also used for the favicon and loading screen.
- **CRM logo & name** (system admin → account menu → *CRM logo & name…*): upload a PNG, JPG, WebP or SVG and change the name and subtitle. It appears in the sidebar, login page and page titles.
- **Business logo** (business admin → Settings → *Change logo…*, or a business card's ⋯ menu): appears on the card, in that business's sidebar, page headers and its own login page. Uploads are shrunk to 160px in the browser. The server accepts image data only (no HTML/scripts) up to about 90 KB.

## v7.2 — personal accent colour, no brand red
- Each person picks an **accent colour** (Black — default, Blue, Indigo, Violet, Teal, Emerald, Slate, Amber) in the account menu, Settings → Appearance, or the Settings button in the sidebar. It drives the logo mark, buttons, the active sidebar item, badges, selections and charts, in both themes (black becomes near-white in dark mode). It's saved per login.
- Red is now used only for real errors and delete actions. Overdue / attention KPIs use amber.
- Business colours left at the old default red follow the accent.
- Neutral near-black dark theme, a softer light theme, smooth hover and dialog motion (turned off for people who prefer reduced motion), and a frosted top bar.

## What's new in v7 (29 Nov 2026)

**One design across the whole app**
- **Light and dark themes**, plus *System* (follows your computer). Switch from the sun/moon button in the top bar, the account menu, or Settings → Appearance. It changes instantly and is remembered per login. All colours come from shared variables in `public/css/app.css` (v7 block), so every page, table, sheet, modal, menu, toast and the login page follow the theme.
- **4px corners** on controls and **6px corners** on cards and dialogs. Subtle shadows, primary blue `#2563EB` for actions, RAREVO red kept for the logo mark.
- **Sidebar with groups:** Workspace, CRM, People, Marketing & integrations, Management, Administration.
  - It has the brand, a business switcher, active-page highlight, badges (follow-ups due, access requests), Help & shortcuts, and your profile.
  - **Collapse to icons** with the panel button. Tooltips appear on hover, badges stay visible, and the choice is remembered without reloading or losing filters.
  - On phones it becomes a **drawer** (☰ in the top bar).
  - Every item maps to an existing page and only shows if your role allows it.
- **Top bar:** breadcrumbs (Businesses / Business / Page / Sheet), theme, notifications, account. Each business page starts with a title, a one-line description and the business name and status.
- **Sheet toolbar** reorganised into **Search · Filters (with an active count) · Sort · Clear** | **Row · Column · Insert · Import · Export · View ▾ · More**. Filters open in their own panel. View holds wrap, freeze, full screen, columns and column permissions.
- New favicon, loading screen with the logo, and no white flash when loading in dark mode.

**Reports and numbers (audit fixes)**
- **By person / By sheet / By source** now always add up to the period totals, and every table has a **Total** row:
  - before, sources outside a fixed list (e.g. "Live sheet", website forms) were left out of *By source*
  - leads owned by removed users were missing from *By POC*
  - managers only saw themselves
- The KPI is renamed **"Revenue ÷ marketing cost"** and marked *not profit ROI*. Win rate = won ÷ (won + lost), both by closing date. Records added are counted by creation date. Values show "—" when there is nothing to divide by.
- Overview dashboard:
  - "Open follow-ups" no longer counts follow-ups already marked done
  - the "Unassigned" filter works
  - numbers are formatted (3,000)
- The Reports CSV now includes the By-source table.

**Pages**
- **Follow-ups:** a new **List** view (default) with overdue / later today / upcoming / completed counts, search, and the grouped list (Overdue, Next 30 minutes, Today, Tomorrow, This week, Later). The **Sheet** view is unchanged. This also fixed a broken "all follow-ups" function.
- **Activity log:** filters for person, action type (sign-ins & passwords, edits, deletions, imports & syncs, access & users) and time, with a result count.
- **Users:** status (Active / Temp password / Blocked), created date, leads, and a Login panel per person.
- **Settings:** Appearance (theme, sidebar) and Account (password, sessions) at the top.

**Not changed (on purpose):** API contracts, data model, permissions, calculations other than the fixes above, virtual rows and the rest of the v6 performance work.

**Tests:** `bash tests/run.sh` gives 60 API + 11 Worker + 41 browser checks. The new checks cover theme switching, dark grid, theme and sidebar remembered after reload, collapsing without losing filters, the mobile drawer, the follow-up list, and report totals reconciling.

**Performance (100k rows, desktop, after v7):** load about 1.7 s, smooth-scroll 95th-percentile frame 26–38 ms, 0–2 frames over 50 ms, search 0.3 s, cell save 54 ms. That's the same range as v6.

**Still open:** no calendar view for follow-ups yet, and no separate *Analytics* or *Staff* pages (Reports, the Overview dashboard and Team & access cover them, so no duplicate pages were added). Plus the v6 gaps below (server-side paging, column virtualisation, Excel parsing in a Web Worker).

## What's new in v6 (29 Nov 2026)

**Screen and speed**
- The app now fills the whole window: the top bar and sidebar touch the edges, and on sheet pages the grid uses every pixel down to the sheet tabs. Text, rows (26 px) and buttons are more compact, and the layout adjusts by itself from small laptops to wide monitors and phones.
- The sheet draws only the rows on screen (about 40), so 100,000 rows scroll like 50. Rows that scroll in or out are added or removed one at a time instead of redrawing everything.
- Page data is gzip-compressed (100,000 rows go from 36 MB to 2.3 MB), and rows no longer carry their activity log until you open one.
- Imports are about 40× faster on big sheets (100,000 rows in about 1 s). Server lookups by record id use an index.
- Follow-up reminders arrive as one grouped notice ("12 follow-ups in the next 30 minutes") instead of one pop-up per lead.

**Logins and security**
- There's a new login page with a business dropdown, account type, show/hide password, Remember me, Forgot password help and a loading state. The account type is only a hint: the server always uses the role stored on the account.
- There are five roles: **System admin**, **Business admin**, **Manager** (works on every sheet and lead, imports and assigns, but has no team, settings or connections), **Team member** (previously "POC") and **Viewer** (read-only).
- Login code is shared by the Node server and Cloudflare (`core.auth`). It provides:
  - 5 wrong tries locks the login for 15 min
  - blocked users and revoked businesses cannot sign in
  - session tokens are stored hashed
  - a login cookie that lasts only for the browser session when Remember me is off
  - cross-site requests are blocked
  - your current password is required to set a new one, and a new password signs out your other devices
  - new passwords need at least 8 characters
- **Temporary passwords:** the System admin (or a Business admin for their own team) uses **Login → Generate temporary password**. The temporary password is shown **once**, and the person must change it at their next sign-in. You can also force a password change, sign someone out of every device, or block and unblock their login.
- **Open as / Client view** is recorded in the activity log ("Opened the CRM as …").

**Super Admin dashboard**
- Live totals from the database: businesses (active, onboarding, paused, revoked), business admins, team members, leads, sheets, follow-ups (overdue), and connected WhatsApp, Meta and websites. Recent activity is shown too.
- Business cards show the business ID, admin and login ID, created date, website status and a **⋯** menu with:
  - Open, Details, Client view
  - Login ID & password
  - Activate, Onboarding, Pause, **Revoke access** (signs everyone out and blocks logins, keeps data)
  - Users, Permissions, Activity, Settings
  - **Delete** (you must type the business name)

**Sheets**
- **⋯ More** opens one searchable panel with every tool: sheet, rows & columns, formatting, dropdowns, data (sort, find & replace, duplicates), permissions, automation, history, export (selected rows, print) and tools (keyboard shortcuts, restore default layout). Actions you are not allowed to use are greyed out.
- **Dropdown library** (More → Dropdown library):
  - Make named lists once (single or multi-select) with a colour per option, a default, required, disable/restore and drag-to-reorder.
  - Use a list on any custom column (column ▾ → *Use a dropdown from the library*). **Renaming an option renames it in every cell that uses it** (options keep a stable id).
  - **Conditional dropdowns:** for example, "Service" only shows the options allowed for the chosen "Industry".
  - *Add starter dropdowns* creates Lead status, Priority, Lead interests, Lead source and POC.
- **Column permissions** (More → Column permissions, Business admin only):
  - For each column, set Manager, Team member and Viewer to Edit, View only or Hidden, and mark it Locked or Required. You can also override this for individual members.
  - Hidden columns are removed **on the server**, so they can't be read through the API, the browser or exports. View-only, locked and required columns are enforced on the server too.
- **History:** every cell change is kept (who, when, old → new) for the last 15,000 changes. See it from right-click → *Cell history*, column ▾ → *Column history*, More → *Sheet history*, or a record's *Cell history*.
- **Duplicate sheet**, **Find & replace** and **Export selected rows** are new.

**Fixes found in the audit**
- Node server: blocked users could still sign in, and there was no wrong-password lockout.
- Any member with view access could bulk-insert rows into a sheet.
- Deleting a business left its admins as loose staff accounts that could still sign in. They are now blocked.
- DELETE request bodies were never read, so delete confirmations were skipped.

### Performance (measured, not estimated)
Measured on the Leads sheet in headless Chrome at 1366×768, on the Node server. "Slow CPU" = Chrome's 4× CPU slowdown, a stand-in for a 4 GB budget laptop. Smooth scroll = 120 px per frame for 150 frames.

| Rows | Load | Rows in page | Smooth scroll, median / 95th frame | Search | Filter | Save one cell | JS memory |
|---|---|---|---|---|---|---|---|
| 10,000 | 0.6 s | 41 | 16.7 / 26 ms | 0.24 s | 0.08 s | 0.08 s | 9 MB |
| 50,000 | 0.9 s | 41 | 16.7 / 40 ms | 0.28 s | 0.18 s | 0.16 s | 20 MB |
| 100,000 | 1.6 s | 41 | 16.7 / 29 ms | 0.32 s | 0.16 s | 0.11 s | 37 MB |
| 100,000 (slow CPU) | 3.4 s | 41 | 15 / 123 ms | 0.62 s | 0.64 s | 0.32 s | 40 MB |

On a normal desktop, scrolling runs at a steady 60 fps with no frame over 50 ms. With the 4× slowdown most frames still hit 60 fps, but about 1 frame in 3 takes 90–120 ms when new rows are drawn. That test uses software rendering, so it is harsher than a real laptop with graphics acceleration. These numbers have **not** been measured on real 4 GB / 8 GB laptops or phones yet.

### Not done yet (known gaps)
- **All rows still download:** the browser still downloads every row the person may see (compressed). Server-side paging and filtering would make 100k+ sheets lighter on slow phones and networks.
- **Wide sheets:** only rows are virtual, not columns. Very wide sheets (60+ columns) will be heavier.
- **Excel parsing:** big Excel files are still read in the page (not a Web Worker), and imports can't be cancelled midway. Undo last upload, sync history and duplicate detection are unchanged.
- **Conditional formatting:** there are no rules like "red if overdue" beyond the colour labels and automation rules.
- **Teams:** there's no "team" grouping. Row access is either the person's assigned leads plus shared sheets, or everything (manager or admin).
- **Version history:** history is per cell (last 15,000 changes) plus Undo last upload and the deleted rows/columns bins. There are no full point-in-time sheet snapshots.
- **Concurrent editing:** the last save of a cell wins, and other people see changes after they refresh (no live updates).
- **Cloudflare testing:** the Cloudflare Worker was tested against a local SQLite stand-in, not a real Cloudflare deploy.

### Tests
`bash tests/run.sh` seeds throw-away data and runs three suites:
- **API tests** (60): logins, lockout, roles, business isolation, column permissions, history, dropdown rename, credentials, revoke, CSRF.
- **Cloudflare Worker tests** (11).
- **Browser tests** (31): needs Playwright.

`node tests/perf.js` produces the numbers above. Never point the tests at your real `data/` folder.

### New settings (`.env` / Cloudflare variables)
`COOKIE_SECURE=1` (Node behind HTTPS) · `TRUST_PROXY=1` (behind your own reverse proxy) · `LOGIN_BUSINESS_LIST=off` hides the business dropdown, so your client list isn't shown on the public login page. Cloudflare sets Secure cookies automatically.

### Upgrading
No data migration is needed. Existing records, logins and sessions keep working, and old sessions are accepted until they expire. Business admins can now add **Managers** and **Viewers**. Existing "POC" logins are shown as **Team member**.

## Run it

**With Node (Windows, Mac or Linux)**

```bash
cd rarevo-crm
copy .env.example .env        # macOS/Linux: cp .env.example .env
# edit .env and set ADMIN_EMAIL / ADMIN_PASSWORD
npm start                     # or: node server/server.js
```

Then open http://localhost:4000 and sign in with the admin email and password from `.env`. The defaults are `admin@rarevo.local` / `admin123`. Change the password after signing in, from the avatar menu → Change password.

**With Docker (same setup as your Rarevo WhatsApp platform)**

```bash
cp .env.example .env
docker compose up -d --build
```

Data is kept in `./data/db.json`. Back up that file, or use the JSON backup in the app.

## Deploy free on Cloudflare (from GitHub)

The `cloudflare/` folder runs the same CRM on **Cloudflare Workers** (free plan). Data is kept in a Cloudflare **Durable Object** (SQLite storage), which the free plan includes, and website forms and the WordPress plugin work over HTTPS.

1. **Push this folder to a GitHub repository.** Don't upload `data/` or `.env`; `.gitignore` already skips them.
2. In the **Cloudflare dashboard**, go to **Workers & Pages → Create application → GitHub**, choose the repository and click **Save and Deploy**. The Worker name must be `rarevo-crm`, the same as `name` in `wrangler.toml`.
3. **Set your admin password before you open the site:** your Worker → **Settings → Variables and Secrets → Add → Secret**, name `ADMIN_PASSWORD`.
4. **Open** `https://rarevo-crm.<your-subdomain>.workers.dev/#/admin` and sign in with login ID `admin`.
5. **Optional custom domain:** your Worker → **Settings → Domains & Routes → Add → Custom domain**, for example `crm.rarevo.in` (the domain must be on Cloudflare).

Every push to GitHub redeploys automatically, and your data stays in the Durable Object.

**Free plan notes**
- The free plan covers about 100,000 requests a day, which is plenty for a CRM.
- The whole database is saved on every change, which suits up to roughly tens of thousands of records.
- WhatsApp auto-sync runs every 30 minutes (Cron Trigger), but Cloudflare can only reach a Rarevo WhatsApp platform that has a public address, not one on `localhost`.

## Logins and roles

| Role | Who | Sees |
|---|---|---|
| **System admin** | You (RAREVO) | Every business, all master sheets, all follow-ups, all users. Can create businesses and client logins. |
| **Business admin** | Your client (business owner) | Only **their** business: Overview, Sheets, Master sheet, Follow-ups, WhatsApp, Meta ads, Email marketing, Reports, Team, Settings. They never see the businesses list or other clients. They can add their own staff. |
| **Manager** | The client's sales manager | Every sheet and lead of their business: edit, import, assign. No team, settings or connections. |
| **Team member** (was "Staff/POC") | The client's sales people | The records assigned to them, plus the sheets they are given access to. |
| **Viewer** | Read-only people (owner's partner, accountant) | Only sheets shared with them, read-only. Cannot add, edit or delete. |

**Login pages and login IDs**
- **System admin:** signs in at `http://localhost:4000/#/admin` with login ID `admin` (set `ADMIN_USERNAME` / `ADMIN_PASSWORD` in `.env`). From the Businesses page you can open any business directly.
- **Each business:** gets its own branded login page, `http://localhost:4000/#/login/<business-name>`. Share this link with the client and their team.
- **Login IDs:** generated from names, for example `varrun.admin` for the business admin and `varrun.rajitha` for an employee. Passwords are generated by the system.
- **Sharing:** after creating a login you get a ready message to send with **Send on WhatsApp**, **Send with Gmail** or **Copy message**. Use **New password** if someone forgets theirs.

**Sheet access (per sheet: View / Edit)**
- Business admins always have full access.
- For each sheet, the admin chooses which employees can view it and which can edit it (sheet tab ▾ → Access, or Team & access → Access).
- The master sheet has its own "who can open it" setting.
- Someone without access sees **"You don't have access – Request view / edit access"**. The admin sees the request in the bell menu and under Team & access, and can **Allow** or **Deny** it.
- Employees always see the records assigned to them.
- All of this is checked on the server, not just hidden on screen.

**Working in a sheet (like Google Sheets / Excel)**
- **Selecting and editing:** click a cell to select it (blue border, cell name and value shown in the bar on top). To edit, double-click, press Enter, or just start typing. Enter saves and moves down, Tab moves right, Esc cancels, and the arrow keys move between cells.
- **Copy and paste:** Ctrl+C copies the selected cell and Ctrl+V pastes into it. Delete clears it.
- **Dropdowns:** Status, Priority, Source and POC are dropdown chips.
- **Columns:** drag a column border to resize it. Double-click a header to rename it. The ▾ menu on a header lets you sort, rename, insert, hide or delete columns, and **+** adds a new column.
- **Sheet tabs** are at the bottom, with a ▾ menu on each tab. **Categories** are on top. **Full screen** hides everything except the sheet (Esc to exit). **Wrap** turns multi-line text on or off.

## Website plugin and forms (business → 🌐 Website & forms)

- **Any website (HTML, Shopify, Wix, Webflow, custom):** paste the one-line script shown in the CRM before `</body>`. Every form filled on the site is copied into the chosen sheet. Passwords and card fields are never sent, and UTM source and campaign are kept. Someone who fills a form again is updated, not duplicated.
- **WordPress / WooCommerce:** download the plugin from the same page (`public/downloads/rarevo-crm-connector.zip`, source in `wordpress/`) and enter the CRM address and website key under Settings → RAREVO CRM.
  - It captures Contact Form 7, WPForms, Elementor, Gravity Forms and Fluent Forms, as well as new user sign-ups and WooCommerce customers and orders.
  - **Sync existing users now** imports everyone already registered on the site.
- **Forms:** use **Create form**, add questions (short text, long text, phone, email, number, date, dropdown, checkbox), choose the sheet, and share the link (`#/f/<form>`) or the embed code. Questions called Name, Phone, Email and Message fill those fields, and other questions become sheet columns.
- **Hosting:** a live website can only reach the CRM when the CRM is on a public address, such as `https://crm.yourdomain.com` (a VPS, or a Cloudflare Tunnel from your PC). On localhost you can test with the **Send a test lead** button.

## System admin shortcuts
- **Client view / Open as:** enter any business as its admin or employee without a password. A blue bar shows who you are viewing as, with **Back to RAREVO admin**.
- **Profile menu → Business login pages:** every business's login link, its admin login ID, and **Open as admin**.

## Sheet formatting
- Select a cell, then use **B** (bold, Ctrl+B), **I** (italic, Ctrl+I), **A** (text colour), the bucket (row fill colour, for the selected row or all ticked rows), or **✕** (clear formatting).
- To rename a header, double-click it and type. Right-click a header (or use ▾) for sort, rename, insert and delete.

## What's inside

| Area | What it does |
|---|---|
| **Businesses (home)** | A card for each client with WhatsApp/Meta health, records, sheets, WhatsApp contacts and 30-day spend. You can add, search and filter businesses (Active, Onboarding, Paused). |
| **Sheets** | Excel-like grid with editable cells, sorting, search and filters (status, priority, source, POC). It also has colour-coding, custom columns (text, number, date, dropdown, checkbox), bulk select, assign, move and delete, and CSV export. |
| **Upload sheet** | Upload CSV or Excel (.xlsx/.xls). Each tab of an Excel file becomes its own sheet (Sheet 1, Sheet 2 …). You match each column to a CRM field or keep it as a column, and duplicate phone numbers are skipped. |
| **Categories** | Each sheet has a category (Bags, Real estate …). Category chips filter the sheet tabs and the master sheet. |
| **Sheets workspace** | A side panel with Categories, then Master sheet, then the sheet list, plus a **Full screen** button (Esc to exit). **Columns & headers** lets you rename any header, including built-in ones such as Phone → “WhatsApp number”, hide columns you don't use, and add or edit your own columns. You can also double-click a header to rename it. |
| **Email marketing** | Records each campaign's sent, delivered, opened, clicked, replies, leads, unsubscribed and cost. Add them by hand or import a CSV from Gmail, Mailchimp, Brevo, Zoho or similar. The page shows open rate, click rate, cost per lead, and email cost in Reports. |
| **Master sheet** | Every record from every sheet of a business in one grid, with Sheet and Category columns and all custom columns merged by name. There's also a global master sheet across all businesses. Edits there update the original sheet. |
| **Auto fields** | Date added is recorded automatically. The closure date fills in when status becomes Won or Lost. Sale price, priority, next follow-up and POC are on every record. |
| **Access** | Admins see everything. A POC only sees records assigned to them, and the server enforces this. New leads can be shared out to POCs in turn (round-robin), per business. |
| **Follow-ups** | Grouped by Overdue, Next 30 min, Today, Tomorrow and This week. A pop-up and browser notification appear 30 minutes before each follow-up while the CRM is open. You can mark a follow-up done or snooze it. |
| **Google Calendar** | The Meet button opens a filled-in Google Calendar event. Guests are the business's default emails, the POC and the lead. |
| **WhatsApp (view-only)** | Shows contacts, a summary and chat history pulled from Rarevo. You can add selected contacts, or all new ones, to any sheet. Replies and automations stay in Rarevo. |
| **Meta ads** | Daily spend, impressions, clicks and leads per campaign, synced from the Marketing API and stored in the CRM. Also shows cost per lead, won revenue from Meta leads and ROAS. You can import lead-form leads into a sheet, add spend by hand or import a spend CSV. |
| **Reports** | This week, last week, month or custom dates. Broken down by POC, by sheet and by source, with revenue, win rate, Meta spend and ROAS. Downloads as CSV, which opens in Excel. |
| **Team** | Add admins and POCs with their own logins. |

## Connect Rarevo WhatsApp

1. In Rarevo, open **Businesses → (business) → CRM → Connect to CRM** and copy the **API URL**, **API key** and **API password**.
2. In the CRM, open the business card → **Connect** → **Rarevo WhatsApp**, paste the three values and press **Connect**.
3. On the **WhatsApp** tab, press **Sync now**. Contacts also re-sync automatically every `SYNC_MINUTES`.

The CRM calls (GET only): `/summary`, `/contacts?page=&limit=` and `/contacts/:number/messages`, with the headers `Authorization: Bearer <API key>` and `X-Api-Password: <API password>`.

> **Docker tip:** if the CRM runs in Docker and Rarevo runs on the same PC, use `http://host.docker.internal/api/crm/v1` instead of `http://localhost/api/crm/v1`.

If your Rarevo API uses different field names, edit `normContact` / `normMessage` in `server/integrations.js`. They already accept the common names (`number`/`phone`/`wa_id`, `name`/`profile_name`, `last_message`, `direction`/`from_me` …).

## Connect Meta

1. In Meta Business Settings, go to **System users** → **Generate token**, with the permissions `ads_read`, `leads_retrieval`, `pages_show_list`, `pages_read_engagement` and `pages_manage_ads`.
2. In the CRM, open the business → **Connect** → **Meta ads** and enter:
   - the **Ad account ID** (`act_…`)
   - the **access token**
   - the **Facebook Page ID**, which is needed for lead forms
3. On the **Meta ads** tab:
   - **Sync spend** stores day-by-campaign spend.
   - **Import lead-form leads** adds leads to a sheet. Extra form questions become columns.

The token is kept on the server only and is never sent back to the browser.

## Project structure

```
cloudflare/worker.mjs   Cloudflare Workers version (Durable Object storage)
wrangler.toml           Cloudflare config
server/server.js        HTTP server, login/sessions, team, static files, auto-sync
server/integrations.js  Rarevo CRM API + Meta Graph API (read-only)
public/js/core.js       Data rules (shared by server and the browser demo)
public/js/app.js        The whole UI (no build step)
public/js/demo.js       Demo mode with sample data (used only without the server)
public/css/app.css      Styles — white, compact, 3px corners
public/embed.js         Website collector script (paste on any website)
wordpress/              WordPress plugin source (zipped in public/downloads/)
```

## Notes

- **Demo mode:** if you open `public/index.html` without the server, it runs in demo mode, with sample data kept in that browser only.
- **Excel import:** reading `.xlsx` loads the SheetJS library from cdnjs, so it needs internet. CSV import works offline.
- **Reminders:** reminders appear while the CRM is open in a browser. WhatsApp or email reminders would need a sending service (for example your Rarevo platform) added to `server/server.js`.

## Excel-style sheet (v5)

- Click a column letter to select the column, or a row number to select the row. Shift-click to select more. Drag across cells to select a block.
- Delete clears the selection. Ctrl+C / Ctrl+V copies and pastes blocks, including from Excel. Ctrl+Z / Ctrl+Y undo and redo. Ctrl+B / Ctrl+I format the selection.
- Drag a column letter to move the column (or use Alt+←/→). Drag a row number to move the row. Drag the bottom edge of a row number to change its height; double-click the edge to reset it.
- Use the blue square at the corner of the selection to fill down.
- Right-click a column letter for: Clear, Delete (goes to *Deleted columns*), Insert left/right, Rename, Move, Swap with…, and Sort.
- Sheet tab ▾ menu: Upload into this sheet, Undo last upload, Remove junk rows, and Deleted columns.

## Upload Excel

- The heading row is found automatically, and title or "Total…" rows are skipped.
- For an existing sheet, choose one of these modes:
  - **Replace:** the sheet becomes exactly like the file.
  - **Update + add**
  - **Only add new**
- You see a summary before anything changes. Status, POC, follow-ups and colours are kept for matching people.

## Master sheet

The **Master sheet** is in the left rail. It shows every sheet plus WhatsApp chats (auto-added), website, forms and Meta leads. It shows one row per person and has source filters.

## Excel two-way sync (OneDrive / SharePoint) — one-time setup

1. Go to https://portal.azure.com → **Microsoft Entra ID** → **App registrations** → **New registration**.
2. Name: `RAREVO CRM`. Supported account types: **Accounts in any organizational directory and personal Microsoft accounts**.
3. Redirect URI: platform **Web**, URL `https://YOUR-CRM-DOMAIN/api/ms/callback` (for example `https://rarevocrm.kkittunaik123k.workers.dev/api/ms/callback`). Click **Register**.
4. Copy the **Application (client) ID**.
5. **Certificates & secrets** → **New client secret** → copy the **Value** (shown only once).
6. **API permissions** → Add → Microsoft Graph → Delegated → `Files.ReadWrite.All`, `User.Read`, `offline_access` → Add.
7. In Cloudflare: Workers → rarevocrm → Settings → Variables and Secrets → add
   - `MS_CLIENT_ID` = the client ID (Text)
   - `MS_CLIENT_SECRET` = the secret value (Secret)
   (For the Node server, set the same two environment variables.)
8. In the CRM: sidebar → **Live sheet sync** → a sheet → ③ **Sign in with Microsoft** → paste the workbook link (Excel → Share → Copy link) → pick the worksheet → **Sync now**.

How it syncs: Excel rows come into the CRM (new people added, details updated). The CRM writes Status, Priority, POC, Next follow-up and Notes back into columns next to the sheet's own columns. If a value changed in Excel since the last sync, Excel's value is used; otherwise the CRM's value is kept. Runs automatically every 30 minutes, or press Sync now.

## Data storage (Cloudflare)

Records are stored one per row in the Durable Object's SQLite database (table `recs`); everything else in table `kv`. Only changed records are written on each save. Data saved by older versions is moved over automatically on first start.
