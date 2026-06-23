# Universal Data Bridge

The **Universal Data Bridge V2** is a secure, high-performance desktop synchronization studio. It allows database administrators and engineers to stream data between relational databases and cloud datastores without altering production tables or writing custom synchronization scripts.
---
## How It Works & Architecture
The bridge operates on a **Stateless-to-Source, Checkpoint-Driven Architecture**. Here is a look at what happens under the hood:
```
[ Source DB ] ────────► [ In-Memory Stream ] ────────► [ Target DB ]
     ▲                        │                             ▲
     │                 (Apply Mappings)                     │
(Read Deltas via              │                      (Write Batches)
Native CDC/Streams)           ▼                             │
     │               [ SQLite State Store ] ────────────────┘
     │               - Stores Checkpoint (LSNs, Tokens)
     └────────────── - Tracks Telemetry & Sync Logs
```
### 1. In-Memory Streaming (Zero Persistence of Your Data)
*   **Volatile Transit**: The bridge **never stores or caches your production database records** on your local machine. 
*   **Memory Pipelines**: Records are queried in small batches (typically 500-1000 items), loaded into temporary system memory, transformed according to your mapping rules, written to the destination, and immediately garbage-collected.
### 2. Flagless Delta Tracking
*   **Legacy Sync (V1)** required adding columns like `is_synced` to your production tables. This forced external apps to reset flags on every write, leading to data drift.
*   **Modern Sync (V2)** queries native database logs and sequencing engines (like SQL Server Change Tracking or Postgres `xmin` transaction logs) to detect what changed. The bridge records the last successfully synced sequence number (checkpoint) inside its local configuration database.
---
## Local Footprint & Security Model
We take data privacy and credential security seriously. Below is exactly what the application writes to your device.
### 1. Where is my configuration saved?
All settings, pipeline mappings, checkpoints, and telemetry logs are kept locally in a sandboxed SQLite database file (`state.db`) in these default folders:
*   **Windows**: `C:\Users\<YourUsername>\AppData\Roaming\universal-data-bridge\state.db` (accessible via `%APPDATA%/universal-data-bridge/`)
*   **macOS**: `~/Library/Application Support/universal-data-bridge/state.db`
*   **Linux**: `~/.config/universal-data-bridge/state.db`
### 2. Credential Encryption (AES-256-GCM)
Your database passwords, connection URIs, and service accounts are **never saved in cleartext**.
*   **Master Key**: The application generates a 256-bit cryptographic key when first launched and saves it securely on your local file system.
*   **Cipher Block**: Connection strings are encrypted using **AES-256-GCM** before being written to `state.db`. 
*   **Runtime Decryption**: Decryption occurs only in volatile memory during connection pool initialization and is flushed immediately after connections are established.
---
## Technology Stack & Why We Chose It
*   **Electron (v34+) & Node.js (v22 LTS)**: Provides a secure, desktop container running on a dedicated process. The database drivers run on a low-latency main process separate from the user interface.
*   **React 19 & Tailwind CSS**: Drives a responsive interface for schema mapping, configuration, and monitoring.
*   **`better-sqlite3`**: A native C++ compiled SQLite driver used for storing checkpoints. We use it because it runs synchronously on the main thread, guaranteeing ACID compliance and preventing pipeline checkpoints from becoming corrupted during heavy write operations.
*   **Recharts**: Provides real-time rendering of your data throughput speeds directly in the dashboard.

---
## Database Setup & Configuration Instructions

To run synchronization pipelines successfully, each database connector must be properly configured according to the requirements below.

### 1. Microsoft SQL Server (MSSQL)
The MSSQL adapter requires enabling **TCP/IP connections** and configuring **Change Tracking** to fetch deltas without adding custom columns to your tables.

#### A. Configure TCP/IP and SQL Server Browser
1.  Open **SQL Server Configuration Manager** on the database host.
2.  Navigate to **SQL Server Network Configuration** -> **Protocols for [Your Instance Name]**.
3.  Right-click **TCP/IP** and select **Enable**.
4.  Right-click **TCP/IP** and select **Properties**. Under the **IP Addresses** tab, scroll to the bottom to **IPAll** and set the **TCP Port** to `1433` (or your desired custom port).
5.  Navigate to **SQL Server Services**, right-click **SQL Server Browser**, and select **Properties**. Set its startup type to **Automatic** and click **Start**.
6.  Restart the **SQL Server** service to apply changes.

#### B. Enable Change Tracking
Run the following SQL commands using SSMS to enable tracking globally on your database and locally on your target tables:
```sql
-- 1. Enable Change Tracking globally on the database
IF NOT EXISTS (SELECT 1 FROM sys.change_tracking_databases WHERE database_id = DB_ID())
BEGIN
    ALTER DATABASE CURRENT 
    SET CHANGE_TRACKING = ON (CHANGE_RETENTION = 7 DAYS, AUTO_CLEANUP = ON);
END;

-- 2. Enable Change Tracking on the target table (repeat for each mapped table)
IF NOT EXISTS (SELECT 1 FROM sys.change_tracking_tables WHERE object_id = OBJECT_ID('[dbo].[YourTableName]'))
BEGIN
    ALTER TABLE [dbo].[YourTableName] 
    ENABLE CHANGE_TRACKING WITH (TRACK_COLUMNS_UPDATED = OFF);
END;
```

---

### 2. PostgreSQL
The PostgreSQL adapter tracks deltas using system transaction seq IDs (`xmin`).

#### A. Allow Remote Client Connections
1.  Open your PostgreSQL configuration file `postgresql.conf` (usually in the data directory) and ensure it listens on the correct address:
    ```ini
    listen_addresses = '*'
    ```
2.  Open `pg_hba.conf` and authorize connections from the client IP (or your subnet):
    ```ini
    # Allow MD5/SCRAM authenticated connection from a specific range or host
    host    all             all             0.0.0.0/0               scram-sha-256
    ```
3.  Reload or restart the PostgreSQL service to load the configuration.

#### B. Deltas and Deletions
Postgres uses the implicit system column `xmin` (cast as `xmin::text::bigint`) to track row insertions and updates relative to SQLite checkpoints. Since physical deletions remove rows entirely, deletions must be tracked using soft-delete fields (e.g. `is_deleted = true`) or a triggers-based deletion audit table.

---

### 3. MongoDB
The MongoDB adapter uses event-driven **Change Streams** to track data mutations in real time.

*   **Replica Set Requirement**: MongoDB Change Streams require a **Replica Set** deployment (or a sharded cluster). Change Streams will *not* function on a standalone MongoDB instance.
*   **Permissions**: Ensure the connecting user has sufficient read privileges on the target database to watch collections and write resume tokens.

---

### 4. Google Cloud Firestore / Firebase RTDB
Cloud database endpoints require secure authentication tokens.

1.  Navigate to the **Firebase Console** -> **Project Settings** -> **Service Accounts**.
2.  Click **Generate New Private Key** to download the credentials JSON file.
3.  When creating a connector in the Data Bridge Studio, upload or paste this service account JSON block. The system will encrypt it using AES-256-GCM and store it securely in the local SQLite engine.

---

## Disclaimer of Liability

**Please read this disclaimer carefully before deploying the application.**

> [!WARNING]
> **NO WARRANTY & LIABILITY LIMITATION**
> 
> This software is provided "as is", without warranty of any kind, express or implied, including but not limited to the warranties of merchantability, fitness for a particular purpose, and non-infringement.
> 
> Under no circumstances shall the developer(s) or copyright holders be liable for any claim, damages, data loss, connection interruption, database corruption, production downtime, security breach, or other liability, whether in an action of contract, tort, or otherwise, arising from, out of, or in connection with the software or the use or other dealings in the software.
> 
> **MANDATORY PRE-PRODUCTION TESTING**
> 
> You are solely responsible for verifying the compatibility and suitability of this tool for your system environments. You are strongly advised to thoroughly test all synchronization pipelines, conflict resolution rules, and connection parameters in a staging or development environment with non-production datasets before applying them to production systems.
