# Release v2.0.0 — Universal Data Bridge

Initial release of the Universal Data Bridge V2 — a stateless-to-source, checkpoint-driven database synchronization desktop application.

### 🔄 Stateless-to-Source Synchronization Engine
Tracks database deltas without modifying production schemas. No `is_synced` flag columns — uses native database change detection mechanisms and stores checkpoints internally via SQLite.

### 🗄️ Database Adapters
- **Microsoft SQL Server** — Change Tracking adapter with automatic CT enablement, delta retrieval via `CHANGETABLE`, and Insert/Update/Delete operation support.
- **PostgreSQL** — `xmin` transaction visibility tracking adapter with high-watermark checkpoint management.
- **MongoDB** — Event-driven Change Stream adapter with binary resume token persistence for fault-tolerant real-time sync.
- **Google Firestore / Firebase RTDB** — Real-time `onSnapshot` streaming adapters with timestamp-based checkpointing.

### 🎨 Pipeline Designer & Mapping Studio
- Multi-step pipeline setup — pair connectors, select sync direction (local-to-cloud, cloud-to-local, two-way), define schema mappings.
- Schema introspection — automatic discovery of tables, columns, and document fields.
- Drag-and-drop field mapping with dot-notation nesting support.
- Auto-matcher — Soundex/Levenshtein phonetic matching for unmapped fields.
- Mongoose schema parser — paste schema definitions to auto-generate mapping rules.
- Exclusion logic — mapped fields hidden from selectors; deleting a mapping restores them.

### 📊 Real-Time Dashboard
- Telemetry metrics — live status indicator, total records synced (today), average latency, failure count.
- Throughput timeline — interactive Recharts area graph with configurable timeframes (30m, 1h, 4h, 12h, 24h, Today).
- Pipeline thread status cards with Active / Halted / Faulted / Disabled badges. Click a badge to jump to that pipeline's logs.

### 📜 Live Logs Console
- Virtualized terminal viewport with real-time IPC log broadcasting.
- Level filtering (All, Errors, Warnings, Verbose).
- Pipeline log filter dropdown to scope logs to a specific pipeline.
- Persistent clear — marks logs as cleared in the database.
- Click-to-navigate — click any status badge or log entry to jump to the relevant configuration.

### 🔒 Security & Credential Management
- AES-256-GCM encryption for all database passwords, connection URIs, and service account keys.
- 256-bit master key generated at first launch, stored securely on the local filesystem.
- Runtime-only decryption — credentials decrypted only in volatile memory during connection pool initialization.
- Electron context isolation (`contextIsolation: true`, `nodeIntegration: false`, sandboxed preload bridge).
- Strict Content Security Policy headers in production builds.

### ⚙️ Orchestration & Engine Controls
- Master engine toggle — global halt/resume for all active pipelines.
- Per-pipeline toggle — individual enable/disable with fault-tolerant auto-start.
- Scheduled interval sync — configurable sync intervals per pipeline.
- Bidirectional sync with conflict resolution policies (last-write-wins, source-authoritative, cloud-authoritative).
- Auto-start on boot — active pipelines resume automatically when the application starts.
- Connection fault handling — errors logged as telemetry ERROR entries; pipelines marked as Faulted in the UI.

### 🧩 Connector Management
- CRUD operations for database connector configurations.
- Test connection — on-demand connectivity testing with success/failure feedback.
- Background entity prefetching — automatically loads available tables/collections after registering a connector.
- Supported types: PostgreSQL, SQL Server, MongoDB Atlas, Firebase Firestore, Firebase Realtime Database.

### 📦 Build & Distribution
- Electron Builder — cross-platform packaging (Windows `.exe`, macOS `.dmg`, Linux `.AppImage`).
- GitHub Actions CI — automatic release creation on pushes to `main`.
- Vite build pipeline — fast HMR in development, optimized production bundles.

## Known Issues
- PostgreSQL adapter cannot detect hard deletes natively; requires soft-delete fields or a trigger-based audit table.
- MongoDB Change Streams require a Replica Set deployment — not supported on standalone instances.

