# BoloKhata — Voice-First Digital Ledger for Campus Canteens

**BoloKhata** (*बोलो और हिसाब रखो*) is a mobile-first, voice-first digital ledger built for a small Indian campus canteen operator. It replaces repetitive handwritten paper order entry with Hindi, Hinglish, and English voice commands—or fast manual fallback—while keeping all prices, bill calculations, stock deductions, and customer credit (*Khata*) balances strictly deterministic on the backend.

---

## Problem Statement, Site & Target User

- **Canteen Name & Location:** Tirath Raj Canteen, MNNIT Allahabad, Prayagraj (from [fieldwork.md](fieldwork.md))
- **Target User:** **Tirathraj**, Canteen Owner (responsible for taking customer orders, managing stock, and tracking payments)
- **Actual Problem Statement (from [research.md](research.md) & [fieldwork.md](fieldwork.md)):**
  1. Customer orders are recorded by hand on pieces of paper.
  2. Orders often contain multiple items (e.g., Aloo Paratha, Chai, Samosa, Kurkure, Maggi) that must be written down individually.
  3. During rush hours, students wait longer while orders are written manually, and order modifications make paper slips harder to manage.
  4. Conventional computer-based POS and inventory software is inaccessible for the owner because typing every order is complicated, the interfaces are English-first, and conventional multi-counter POS setups are heavier than the workflow needs.
  5. Stock tracking (knowing what is running low) and payment/credit tracking are also difficult to keep track of on paper.

---

## Fieldwork Findings

From on-site observation and conversation notes in [fieldwork.md](fieldwork.md) (17 December 2026):

- **Paper-based workflow & rush-hour bottlenecks:** Orders are written on paper slips; edits/corrections during busy periods complicate manual tracking.
- **Language & typing barriers:** Typing item names in English-only forms is a primary adoption barrier, even more than the lack of billing software itself.
- **Stock & payment pain points:** The owner struggles to identify which packaged items are running low and to track pending customer payments.
- **Collected raw data ([data.csv](data.csv)):** `78` item rows across `30` distinct orders (`ORD-001` through `ORD-030`) collected between `13:00:00 IST` and `13:59:00 IST` on `2026-12-17`.
- **Unmeasured metrics:** Manual vs. voice entry timings were not recorded during fieldwork, so entry-time reduction and correction-rate comparisons are honestly reported as **`Not measured`**.

---

## Proposed Solution & Features

BoloKhata turns a single spoken or typed Hindi/Hinglish/English sentence into a menu-verified, editable bill preview before saving:

- **Mobile-First, Voice-First UI (`360px` mobile & desktop):** Warm off-white background (`#FAF8F4`), deep green primary controls, white cards, bottom navigation on mobile, sidebar on desktop, and live **English / हिंदी** label toggle across 5 sections (`Home`, `Orders`, `Inventory`, `Khata`, `Reports`).
- **Hindi/Hinglish Voice & Offline Fallback:** Browser `MediaRecorder` → Groq Whisper (`whisper-large-v3-turbo`) → Groq `openai/gpt-oss-20b` → strict Zod validation → 6-step catalogue matcher (`normalize` → `exact name` → `exact alias` → `longest phrase` → `conservative fuzzy` → `clarification`). Works offline with a deterministic Hindi/Hinglish parser when `GROQ_API_KEY` is absent or rate-limited.
- **Product Catalogue & Dual Inventory:** `25` seeded products (`24` menu items + `Bread Omelette` from `data.csv`) with `104` Hindi/Hinglish/English aliases editable in the Inventory UI. Packaged items & Ice Cream track and deduct stock; freshly prepared items track sales quantities without requiring finished-product stock.
- **Deterministic Order & Billing Engine:** Backend-only integer-paise pricing, `POST /api/orders/preview`, idempotent `POST /api/orders`, atomic `PATCH /api/orders/:id` (preserving historical unit prices), and single-restoration `POST /api/orders/:id/cancel` with `StockMovement` audit trails.
- **Customer Khata & Payment Ledger:** Transaction-derived balances (paid orders never add debt; unpaid orders increase balance), partial payments allocated FIFO (oldest unpaid order first), overpayment & duplicate payment guards, same-name customer disambiguation (`identifier` / `phone` / `id`), and voice Khata commands (`RECORD_PAYMENT`, `CHECK_CUSTOMER_BALANCE`, `LIST_OUTSTANDING_CUSTOMERS`).
- **Fieldwork CSV Import, Analytics & Replay:** Separated `HistoricalOrder` storage (never deducts live inventory), malformed row reporting with exact line numbers, duplicate import prevention, Recharts visualizations, CSV export, and non-mutating order replay.

---

## Technology Stack

- **Frontend:** React 19, Vite 7, Tailwind CSS 4, Lucide React, Axios, Recharts
- **Backend:** Node.js (v22+), Express 5 (modular monolith)
- **Database:** SQLite with Prisma ORM (`6.19.3`)
- **Validation:** Zod 4
- **AI Services:** Groq Whisper (`whisper-large-v3-turbo`) & Groq `openai/gpt-oss-20b`
- **Testing:** Vitest 3 (`node`, `jsdom`, `@testing-library/react`)

---

## System Architecture

```text
BoloKhata/
├── data.csv                      # Collected fieldwork observations (read-only)
├── fieldwork.md                  # On-site fieldwork report (preserved)
├── research.md                   # Problem statement & market scan (preserved)
├── evidence/                     # Photographic fieldwork evidence (preserved)
├── backend/
│   ├── prisma/
│   │   ├── schema.prisma         # Product, StockMovement, Customer, Order, OrderItem, Payment, PaymentAllocation, HistoricalOrder*
│   │   └── seed.js               # Idempotent catalogue seeder reading verified prices from data.csv
│   └── src/
│       ├── config/               # Zod-validated env config (bound to 127.0.0.1) + Prisma singleton
│       ├── middleware/           # Multer memory upload, Zod validation, centralized error handler
│       └── modules/
│           ├── health/           # GET /api/health
│           ├── products/         # Product CRUD, aliases, soft delete, transactional restock
│           ├── inventory/        # Low-stock & StockMovement audit endpoints
│           ├── orders/           # Preview, idempotent create, atomic edit, cancel
│           ├── customers/        # Khata balances, FIFO payments, transaction ledger
│           ├── ai/               # STT, LLM/offline parser, longest-phrase matcher, intent router
│           └── reports/          # CSV validator/importer, analytics, replay, CSV export
└── frontend/
    └── src/
        ├── i18n/labels.js        # English & Hindi UI labels
        ├── pages/                # HomePage, OrdersPage, InventoryPage, KhataPage, ReportsPage
        ├── components/           # VoiceCommandPanel, modals, StockMovementsPanel, SystemStatusCard
        └── services/             # Axios API clients (apiClient, healthApi, productsApi, ordersApi, aiApi, khataApi, reportsApi)
```

---

## Installation & Startup Commands (Windows PowerShell)

### 1. Environment Variables

Copy `.env.example` to `.env` at the repository root:

```powershell
Copy-Item .env.example .env
```

| Variable | Default | Purpose |
| --- | --- | --- |
| `HOST` | `127.0.0.1` | Loopback bind host for Express server |
| `PORT` | `5000` | Backend HTTP port |
| `NODE_ENV` | `development` | Runtime environment |
| `CLIENT_ORIGIN` | `http://localhost:5173` | CORS allowed origin |
| `DATABASE_URL` | `file:./dev.db` | SQLite path relative to `backend/prisma/schema.prisma` |
| `GROQ_API_KEY` | *(empty)* | Backend-only Groq key (optional; offline parser works without it) |
| `GROQ_LLM_MODEL` | `openai/gpt-oss-20b` | Configurable Groq chat model |
| `GROQ_STT_MODEL` | `whisper-large-v3-turbo` | Configurable Groq Whisper model |
| `GROQ_TIMEOUT_MS` | `15000` | Request timeout (ms) for Groq API calls |
| `MAX_AUDIO_FILE_BYTES` | `10485760` | Max audio upload size (10 MB) |
| `MAX_AUDIO_DURATION_SECONDS` | `60` | Max audio recording duration (60s) |
| `VITE_API_BASE_URL` | `http://localhost:5000/api` | Optional frontend API base URL |

### 2. Database Setup & Idempotent Catalogue Seed

```powershell
cd backend
npm install
npm run db:generate
npm run db:push
npm run db:seed
```

### 3. Start Backend & Frontend

**Terminal 1 — Backend (`http://127.0.0.1:5000`):**
```powershell
cd backend
npm run dev
```

**Terminal 2 — Frontend (`http://127.0.0.1:5173`):**
```powershell
cd frontend
npm install
npm run dev
```

---

## CSV Data Integration & Actual Numerical Outputs (`data.csv`)

[data.csv](data.csv) columns: `order_id,timestamp,customer_alias,item_name,quantity,unit_price_inr,order_total_inr`.

- Rows sharing the same `order_id` are grouped into one `HistoricalOrder` (`order_total_inr` is present on the first row of each order and blank on subsequent item rows).
- Importing via `POST /api/reports/import-fieldwork` (or the **Import data.csv** button on **Reports**) writes only to `FieldworkImportBatch`, `HistoricalOrder`, and `HistoricalOrderItem`, leaving live `Product.stockQuantity` and live `Order` untouched.

### Verified Outputs Computed from `data.csv`

- **Total rows processed:** `78` (`78` valid rows, `0` invalid rows)
- **Total orders:** `30` (`ORD-001` through `ORD-030`)
- **Total sales amount:** `₹1,957.00` (`195700` paise)
- **Total quantity sold:** `97` units
- **Peak ordering time:** `13:00–14:00 IST` (`30` orders on `2026-12-17`)

**Top 5 Best-Selling Products (by quantity sold):**
1. **Chai:** `28` units (`₹280.00`)
2. **Kurkure:** `12` units (`₹120.00`)
3. **Samosa:** `11` units (`₹132.00`)
4. **Aloo Paratha:** `9` units (`₹270.00`)
5. **Ice Cream:** `6` units (`₹150.00`) *(tied in quantity/revenue with Milk: `6` units, `₹150.00`)*

**Full Product-Wise Sales (`data.csv`):**
`Chai` (`28`, `₹280`), `Kurkure` (`12`, `₹120`), `Samosa` (`11`, `₹132`), `Aloo Paratha` (`9`, `₹270`), `Ice Cream` (`6`, `₹150`), `Milk` (`6`, `₹150`), `Lays Blue` (`4`, `₹80`), `Chowmein` (`3`, `₹150`), `Pyaz Paratha` (`3`, `₹105`), `Simple Maggi` (`3`, `₹105`), `Chola Samosa` (`3`, `₹75`), `Lays Yellow` (`3`, `₹60`), `Fried Rice` (`2`, `₹120`), `Egg Maggi` (`2`, `₹100`), `Bread Omelette` (`1`, `₹40`), `Uncle Chips` (`1`, `₹20`).

---

## What the Application Gets Wrong & Known Limitations

### What the Application Gets Wrong / Edge-Case Failures
1. **Unpriced non-CSV products default to `₹0` and `0` stock:** Because `9` requested menu items (`Coca-Cola`, `Thums Up`, `Sprite`, `Sting`, `Appy Fizz`, `Boiled Eggs`, `Jim Jam Biscuit`, `Coffee`, `Water Bottle`) were not present in `data.csv`, the seeder refuses to invent prices or stock and initializes them at `₹0` and `0` stock. Until the operator enters real prices and restocks packaged drinks/snacks in **Inventory**, voice order previews for those packaged items flag `INSUFFICIENT_STOCK` (`0` available) and show `₹0` unit price.
2. **Offline parser fragility on complex phrasing:** Without `GROQ_API_KEY`, `parseCommandOffline` relies on rule-based Hinglish/Hindi patterns and number words (`1–20`); multi-clause spoken sentences with unusual phrasing or unrecognized regional variations can produce `UNKNOWN` or incorrect item segmentation until corrected in the editable transcript box.
3. **Conservative ambiguity refusal:** Generic terms like `"cold drink"`, `"chips"`, `"paratha"`, or `"anda"`—or bare first names matching two customers (`"Abhinav"`)—cannot be auto-resolved and force manual selection via clarification dropdowns.

### Known Limitations
- **Evaluation timing metrics unavailable:** No manual vs. voice entry duration trials exist in `data.csv` or `fieldwork.md`, so mean/median entry times, percentage reduction, and correction rate are displayed as **`Not measured`**.
- **Single-operator local deployment:** No authentication is implemented; the backend binds strictly to `127.0.0.1` (`HOST=127.0.0.1`) for local use.
- **No automated payment refunds/reallocations:** Editing an order total below existing `PaymentAllocation`s or cancelling an order with recorded Khata payments is blocked (`409 PAYMENT_RECONCILIATION_REQUIRED`) and requires manual resolution.
- **Overpayments disallowed:** Customer payments exceeding outstanding dues are rejected (`400 OVERPAYMENT_NOT_ALLOWED`).

---

## Testing Instructions

Backend tests run against an isolated `backend/prisma/test.db` so `dev.db` is preserved.

```powershell
# Run all backend tests
cd backend
npm test

# Run all frontend tests
cd frontend
npm test

# Build frontend production bundle
cd frontend
npm run build
```

**Verified test results:**
- Backend (`vitest run`): `7` files, `37/37` tests passing.
- Frontend (`vitest run`): `6` files, `15/15` tests passing (mocked API clients and mocked `MediaRecorder` permission errors).
- Frontend production build (`vite build`): Passed.

---

## Three-Minute Demonstration Video

- **Demonstration Video Link:** `[Pending — Insert 3-minute screen recording link here]`
