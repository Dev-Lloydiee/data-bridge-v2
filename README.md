# Universal Data Bridge V2

The **Universal Data Bridge V2** is a secure, high-performance desktop application built on Electron, React 19, and Node.js. It facilitates real-time, bidirectional, or unidirectional data synchronization between relational databases (SQL Server, PostgreSQL) and cloud datastores (MongoDB, Google Cloud Firestore, Firebase Real-time Database) without modifying the schema of production databases.

---

## 🛠️ Database Setup & Configuration Instructions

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

## ⚖️ Disclaimer of Liability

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
