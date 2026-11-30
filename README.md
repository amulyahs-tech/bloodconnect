# BloodConnect — Blood Bank Availability & Inventory System (Zero-Login)

Built from [spec.md](./spec.md) using the supplied `blood_banks_cleaned.csv` (75 blood banks) and `blood_stock.csv` (600 blood group inventory records), with **zero login** required across both public blood search and staff inventory management.

## Project Structure

- `mobile/` — **React Native (Expo SDK 58)** Android-targeted mobile application (`BloodConnect`) with React Navigation bottom tabs & stack views, offline seeded fallback, and live backend sync.
- `backend/` — **Node.js + Express.js + `@libsql/client` (Turso / local libSQL)** REST API with `node-cron` + `nodemailer` reminder scheduler, `express-validator`, rate limiting, and Jest/Supertest tests.
- `admin-dashboard/` — **React.js + Vite** web Administrative Dashboard for managing blood bank inventory, previewing public search, and inspecting/triggering reminders.

---

## Mobile App Features (`mobile/`)

All proposed systems are available directly in the mobile app with **zero login**:

1. **Find Blood (`SearchScreen`)**
   - Filter by city, state, or blood bank name + quick city chips.
   - Filter by blood group (`ALL`, `O+`, `A+`, `B+`, `AB+`, `O-`, `A-`, `B-`, `AB-`) and "In stock only" toggle.
   - Shows unit count, stock status badge (`Available` / `Low Stock` / `Out of Stock`), freshness indicator (`Fresh`, `Aging`, `Stale`), and one-tap **Call** button.
2. **Blood Banks Directory (`BanksScreen` & `BankDetailScreen`)**
   - Browse all 75 blood banks across India.
   - View full address, phone, email, one-tap Call & Email buttons, and all 8 blood group inventory records.
3. **Manage Stock (`StaffInventoryScreen` — Zero Login)**
   - Select any blood bank from the searchable list without username/password.
   - Adjust units with `-` / `+` buttons or direct numeric entry and save directly to the backend (or local device store when offline).
4. **Reminders & System (`RemindersScreen`)**
   - Check backend health and edit the API server URL (e.g., `http://<YOUR_PC_LAN_IP>:4000/api` for Expo Go on Android).
   - View stale blood banks (`24h+` since last update), trigger reminder checks (`POST /api/internal/send-reminders`), inspect reminder dispatch history, and review project disclaimers.

---

## Quick Start

### 1. Start the Backend API (`backend/`)

```bash
cd backend
npm install
npm run seed   # Seeds 75 blood banks & 600 inventory records into local libSQL (or Turso)
npm start      # Runs on http://localhost:4000
```

Run backend tests:
```bash
cd backend
npm test
```

Configure Turso Cloud or SMTP in `backend/.env` (see `backend/.env.example`):
- `TURSO_DATABASE_URL` & `TURSO_AUTH_TOKEN` (defaults to `file:./data/bloodconnect.db` for local zero-config use)
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` (simulates cleanly in logs when omitted)

### 2. Run the Mobile App (`mobile/`)

```bash
cd mobile
npm install
npx expo start
```

- Scan the QR code with **Expo Go** on Android.
- If running the backend on your PC, open the **Reminders** tab in the app and set the API URL to `http://<YOUR_PC_LAN_IP>:4000/api` (or `http://10.0.2.2:4000/api` for Android Emulator).
- Even without a running backend, the mobile app automatically runs in **Offline Seed Mode** using the 75 blood banks and 600 stock records.

Build Android APK via Expo EAS:
```bash
cd mobile
npx eas build -p android --profile preview
```

### 3. Run the React Admin Dashboard (`admin-dashboard/`)

```bash
cd admin-dashboard
npm install
npm run dev    # Runs on http://localhost:5173 (proxies /api to http://localhost:4000)
```

---

## API Endpoints (`backend/`)

- `GET /api/health` — Service health & database counts
- `GET /api/cities` — City list with bank counts
- `GET /api/search?city={city}&group={bloodGroup}&onlyAvailable={bool}` — Public blood search (rate-limited)
- `GET /api/blood-banks?city={city}&q={query}` — List blood banks
- `GET /api/blood-banks/:bankId` — Blood bank profile and 8-group stock
- `GET /api/admin/inventory?bankId={bankId}` — View bank inventory (zero-login)
- `PUT /api/admin/inventory/:bloodGroup` — Update stock (`{ bankId, available_units }`)
- `GET /api/admin/reminders` — View stale banks and reminder log history
- `POST /api/internal/send-reminders` — Trigger stale-stock reminder check
