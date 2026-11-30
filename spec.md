1. HARDWARE SPECIFICATIONS

Development Machine:

Processor: Intel Core i3 or above (or AMD equivalent)

RAM: Minimum 8 GB (16 GB recommended for running emulator + backend)

Storage: 20 GB free disk space

Display: 1366 x 768 or higher

Network: Wi-Fi or Ethernet

Mobile Device (Testing):

Platform: Android 8.0 (Oreo) or above

RAM: Minimum 2 GB

Storage: 100 MB free space for the app

Network: Wi-Fi or mobile data (4G/5G)

Backend Server (Deployment):

Cloud VPS or hosting instance (e.g., Render, Railway, or AWS EC2)

RAM: Minimum 512 MB

Storage: 1 GB

Network: Public IP with HTTPS support

Database Server (Cloud):

Turso cloud database (libSQL) — serverless, no hardware provisioning required

Storage: 5 GB (free tier sufficient for prototype)

2. SOFTWARE SPECIFICATIONS

Mobile Application (Frontend):

Framework: React Native

Runtime: Expo CLI / Expo Go (Android)

Language: JavaScript (ES6+)

UI Components: React Native core components + React Navigation

Build Target: Android APK (via Expo EAS Build)

Administrative Dashboard (Frontend):

Framework: React.js

Language: JavaScript / TypeScript

UI Library: Material-UI or Tailwind CSS

HTTP Client: Axios or Fetch API

Backend API:

Runtime: Node.js (v18 or above)

Framework: Express.js

Language: JavaScript (ES6+)

API Style: RESTful JSON API

Authentication: JWT (JSON Web Tokens) for admin access

Input Validation: express-validator or Joi

Database:

Primary Database: Turso (cloud-hosted libSQL)

Client Library: @libsql/client

Schema: Blood Banks, Inventory Records, Admin Credentials

Migration Tool: Turso CLI or manual SQL scripts

Reminder & Email Service:

Scheduler: Node-cron (cron expression for periodic execution)

Email Service: Nodemailer with SMTP (Gmail/SendGrid/Mailgun)

Trigger: Scheduled process checks reminder conditions

Development Tools:

Code Editor: Visual Studio Code

API Testing: Postman / Thunder Client

Version Control: Git + GitHub

Mobile Testing: Expo Go app (Android device)

Web Testing: Chrome DevTools

Database GUI: Turso CLI or DBeaver (libSQL support)

3. NETWORK SPECIFICATIONS

Protocol: HTTPS (TLS 1.2 or above) for all API communication

API Base URL: Cloud-hosted backend endpoint (e.g., https://api.bloodconnect.app)

CORS: Configured to allow mobile app and admin dashboard origins

Email Protocol: SMTP (port 587 with STARTTLS or port 465 with SSL)

Rate Limiting: Configured on public search endpoint to prevent abuse

4. DATABASE SPECIFICATIONS

Blood Banks Table:

bank_id (Primary Key, Auto-increment)

name (Text, Not Null)

city (Text, Not Null, Indexed)

phone (Text, Not Null)

email (Text, Not Null, Unique)

Inventory Records Table:

inventory_id (Primary Key, Auto-increment)

bank_id (Foreign Key → Blood Banks)

blood_group (Text, Not Null, Indexed)

available_units (Integer, Not Null, Default 0)

last_update_timestamp (Text, ISO 8601 format, Not Null)

Admin Credentials Table:

admin_id (Primary Key, Auto-increment)

bank_id (Foreign Key → Blood Banks)

username (Text, Not Null, Unique)

password_hash (Text, Not Null)

role (Text, Default 'staff')

Indexes:

idx_city on blood_banks(city)

idx_group on inventory(blood_group)

idx_bank_group on inventory(bank_id, blood_group)

5. API ENDPOINT SPECIFICATIONS

Public Endpoints (No Authentication):

GET /api/search?city={city}&group={bloodGroup} — Search blood availability

GET /api/blood-banks?city={city} — List blood banks in a city

GET /api/health — Health check

Admin Endpoints (JWT Authentication Required):

POST /api/auth/login — Staff login

GET /api/admin/inventory — View own bank's inventory

PUT /api/admin/inventory/{bloodGroup} — Update stock for own bank

GET /api/admin/reminders — View reminder history

Reminder Endpoint (Internal/Cron Trigger):

POST /api/internal/send-reminders — Trigger reminder processing (protected by internal secret)

6. SECURITY SPECIFICATIONS

Authentication: JWT tokens with expiry (e.g., 24 hours)

Password Storage: Bcrypt hashing (10+ salt rounds)

Access Control: Backend-enforced bank-specific restriction (staff can only modify their own bank's inventory)

Input Validation: Server-side validation on all endpoints

SQL Injection Prevention: Parameterised queries via libSQL client

CORS: Restricted to known origins

HTTPS: Enforced in production

Rate Limiting: Applied to public search endpoint

Environment Variables: Secrets stored in .env (never committed to Git)

7. DEPLOYMENT SPECIFICATIONS

Backend Hosting:

Platform: Render / Railway / AWS EC2

Runtime: Node.js 18+

Environment Variables: Database URL, JWT secret, SMTP credentials, Internal API secret

Process Manager: PM2 (for production)

Database Hosting:

Platform: Turso Cloud

Region: Nearest to target users (e.g., Mumbai/India)

Backup: Turso automatic backups + manual export

Mobile App Distribution (Android Only):

Testing: Expo Go (scan QR code on Android device)

Production: APK build via Expo EAS Build

Distribution: Direct APK install or Google Play Store (optional)

Admin Dashboard Hosting:

Platform: Vercel / Netlify

Build: React production build

Domain: Custom domain with SSL

8. TESTING SPECIFICATIONS

Testing Tools:

API Testing: Postman / Thunder Client

Mobile Testing: Expo Go on physical Android device

Web Testing: Chrome DevTools (responsive mode)

Database Testing: Turso CLI queries

Unit Testing: Jest (for backend logic)

Test Devices (Android Only):

Android 10 device (primary)

Android 13 device (secondary)

Chrome browser (admin dashboard)

9. MINIMUM SYSTEM REQUIREMENTS (END USER – ANDROID ONLY)

For Public Mobile App User:

Android 8.0 (Oreo) or above

100 MB free storage

Active internet connection (Wi-Fi or mobile data)

No login required

For Blood Bank Staff (Admin Dashboard):

Modern web browser (Chrome, Firefox, Edge, Safari)

Internet connection

Valid staff credentials

10. PROJECT CONSTRAINTS

The system displays recorded inventory information; it does not verify physical blood availability

Users must contact the blood bank to confirm before making arrangements

The system does not replace medical advice, blood bank procedures, or regulatory processes

Reminder effectiveness depends on deployed backend environment configuration

Turso free tier limits apply for prototype deployment

Android only — iOS support is out of scope for this project