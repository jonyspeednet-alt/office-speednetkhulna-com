# Speed Net Khulna — Office Management & ISP Operations Platform
## পূর্ণাঙ্গ স্ট্যান্ডার্ড সফটওয়্যার ডকুমেন্টেশন (Technical & User Documentation)

> **প্রোজেক্ট নাম:** `office-speednetkhulna-com`  
> **পোর্টালসমূহ:** Internal Office Portal (`office.speednetkhulna.com`) · Channel Partner Portal (`partner.speednetkhulna.com`)  
> **ডকুমেন্ট সংস্করণ:** `v1.2.0` (সর্বশেষ অডিট ও আপডেট: `2026-12-25`)  
> **প্রধান টাইমজোন:** `Asia/Dhaka` (UTC+6)  
> **অফিস ব্রাঞ্চসমূহ (`server/constants/branches.js`):** Corporate Office (`CO`), Sonadanga Office (`SHA`), Gollamari Office (`GOL`), Boyra Office (`BOY`)

---

## সূচিপত্র (Table of Contents)

1. [প্রোজেক্ট ওভারভিউ (Project Overview)](#১-প্রোজেক্ট-ওভারভিউ-project-overview)
2. [সিস্টেম রিকোয়ারমেন্টস ও ইনস্টলেশন (System Requirements & Setup)](#২-সিস্টেম-রিকোয়ারমেন্টস-ও-ইনস্টলেশন-system-requirements--setup)
3. [সিস্টেম আর্কিটেকচার ও ডিজাইন (System Architecture & Design)](#৩-সিস্টেম-আর্কিটেকচার-ও-ডিজাইন-system-architecture--design)
4. [এপিআই ডকুমেন্টেশন (API Documentation)](#৪-এপিআই-ডকুমেন্টেশন-api-documentation)
5. [ইউজার ম্যানুয়াল (User Manual / End-User Guide)](#৫-ইউজার-ম্যানুয়াল-user-manual--end-user-guide)
6. [টেস্টিং ও সিকিউরিটি (Testing & Security)](#৬-টেস্টিং-ও-সিকিউরিটি-testing--security)
7. [রিলিজ নোটস ও চেঞ্জলগ (Release Notes & Changelog)](#৭-রিলিজ-নোটস-ও-চেঞ্জলগ-release-notes--changelog)
8. [সম্পর্কিত টেকনিক্যাল ডকুমেন্টস](#৮-সম্পর্কিত-টেকনিক্যাল-ডকুমেন্টস)

---

## ১. প্রোজেক্ট ওভারভিউ (Project Overview)

### ১.১ উদ্দেশ্য (Purpose)
**Speed Net Khulna — Office Management & ISP Operations Platform** হলো একটি সমন্বিত ফুল-স্ট্যাক ERP, HR, সাপোর্ট টিকেটিং, আইটি অ্যাসেট ম্যানেজমেন্ট, এবং চ্যানেল পার্টনার বিলিং প্ল্যাটফর্ম। এর মূল উদ্দেশ্য হলো একটি ISP প্রতিষ্ঠানের দৈনন্দিন অফিস পরিচালনা, কর্মীদের হাজিরা ও ছুটি, গ্রাহক সাপোর্ট, নেটওয়ার্ক মনিটরিং, এবং রিসেলার/চ্যানেল পার্টনার আর্থিক হিসাব-নিকাশকে একটি নিরাপদ, অডিটযোগ্য এবং স্বয়ংক্রিয় ডিজিটাল সিস্টেমে নিয়ে আসা।

এই সফটওয়্যারটি যেসব বাস্তব সমস্যার সমাধান করে:
- ম্যানুয়াল হাজিরা, ছুটি অনুমোদন এবং পে-রোল হিসাবের জটিলতা দূর করে (ZKTeco বায়োমেট্রিক পুশ ইন্টিগ্রেশনসহ)।
- গ্রাহক সাপোর্ট টিকেট, ফিল্ড টেকনিশিয়ান অ্যাসাইনমেন্ট, 3CX কল ভেরিফিকেশন ও রিপিট সাপোর্ট ট্র্যাকিং সহজ করে।
- চ্যানেল পার্টনার/রিসেলারদের ব্যান্ডউইথ রিকোয়েস্ট, কমিশন, অ্যাডভান্স এবং মাসিক রিকনসিলিয়েশন সম্পূর্ণ স্বচ্ছ ও অপরিবর্তনীয় (immutable) অডিট লগসহ পরিচালনা করে।
- অফিসের IT অ্যাসেট, ডেস্ক-ভিত্তিক বরাদ্দ, ওয়ারেন্টি, RMA ক্লেইম, এবং QR/বারকোড ভিত্তিক অনলাইন ভেরিফিকেশন নিশ্চিত করে।

### ১.২ পরিধি (Scope)
#### মূল মডিউলসমূহ (Core Features)
| মডিউল | প্রধান সুবিধাসমূহ |
|---|---|
| **HR, Attendance & Biometric Access** | ZKTeco ADMS পুশ (`/iclock/*`), ডোর অ্যাক্সেস লগ, রিমোট ডোর আনলক, ব্যক্তিগত হাজিরা (`MyAttendance`), মিসিং আউট-পাঞ্চ ও লেট রিকোয়েস্ট, মাসিক হাজিরা ম্যাট্রিক্স, উইকেন্ড ডিউটি রোস্টার, ছুটি ব্যবস্থাপনা, লিভ ক্যালেন্ডার, পে-রোল ও পে-স্লিপ। |
| **HR Document Generators** | অ্যাপয়েন্টমেন্ট লেটার, প্রমোশন, স্যালারি ইনক্রিমেন্ট, NOC, এক্সপেরিয়েন্স সার্টিফিকেট, নো-ডিউজ, PIP, ডিপার্টমেন্ট চেঞ্জ, পানিশমেন্ট, টার্মিনেশন, ডিভাইস হ্যান্ডওভার, মিটিং মিনিটস এবং Employee of the Month/Year সার্টিফিকেট। |
| **Support Tickets & Field Operations** | সাপোর্ট টিকেট লাইফসাইকেল, ডুপ্লিকেট ডিটেকশন, টেকনিশিয়ান অ্যাসাইনমেন্ট, ওয়ার্ক রিপোর্ট ও ফটো অ্যাটাচমেন্ট, 3CX কল হ্যান্ডঅফ ও CDR ইন্টিগ্রেশন, কল ভেরিফিকেশন কিউ ও অ্যানালিটিক্স, টেকনিশিয়ান হিটম্যাপ ও রিপিট সাপোর্ট রিপোর্ট, ডেইলি ক্লোজিং ড্যাশবোর্ড, SMS পোর্টাল, এবং Expo টেকনিশিয়ান মোবাইল অ্যাপে FCM পুশ নোটিফিকেশন। |
| **Channel Partner Billing & Reseller Portal** | রিসেলার অনবোর্ডিং, ব্যান্ডউইথ রিকোয়েস্ট ও রিপোর্ট, বিলিং রুলস ইঞ্জিন, রেট চেঞ্জ লগ, রেট্রোঅ্যাক্টিভ কারেকশন, পার্টনার অ্যাডভান্স (সিঙ্গেল ও বাল্ক Excel), কমিশন জেনারেশন ও ফাইনালাইজেশন, মাস-শেষের রিকনসিলিয়েশন ও লকিং, Maxim বিলিং সিঙ্ক, এবং পার্টনারদের নিজস্ব সেলফ-সার্ভিস পোর্টাল (`partner.speednetkhulna.com`)। |
| **IT Assets, Inventory & Procurement** | IT Asset ক্যাটালগ (ক্যাটাগরি, ব্র্যান্ড, ভেন্ডর), ফুল PC হার্ডওয়্যার কনফিগারেশন, মোবাইল IMEI ট্র্যাকিং, ডেস্ক-ভিত্তিক সিঙ্গেল-ডেস্ক লকড অ্যাসাইনমেন্ট, ১-পেজ A4 কাট-আউট বারকোড/QR শিট, পাবলিক QR স্ক্যান ভেরিফিকেশন (`/asset-track/:token`), লাইভ ক্যামেরা/USB বারকোড স্ক্যানার, ওয়ারেন্টি ট্র্যাকার ও RMA ক্লেইম লগ, এবং পারচেজ অর্ডার (PO)। |
| **Office Operations & Communication** | অফিস ওয়ার্ক ট্র্যাকার, মার্কেটিং রুট ভিজিট, ইন্টারনেট রেজিস্ট্রেশন ও ফ্রি আইডি, নোটিশ ম্যানেজমেন্ট (টার্গেটেড অডিয়েন্সসহ), ইন্টারনাল ফোন ডিরেক্টরি, ইমপ্লয়ি সাজেশন, ইমপ্লিমেন্টেশন অ্যাপ্রুভাল, এবং WhatsApp অ্যাপ্রুভাল অটোমেশন। |
| **Call Recordings & Media** | অডিও রেকর্ডিং আপলোড, SHA-256 ডুপ্লিকেট ডিটেকশন, রেঞ্জ-বেজড স্ট্রিমিং প্লেব্যাক, ডাইরেক্ট ও রিজিউমেবল বাল্ক ZIP ইমপোর্ট (`S3`-ভিত্তিক স্টোরেজ), এবং ফিচার-ফ্ল্যাগড **Content Studio** মিডিয়া/পোস্ট ওয়ার্কস্পেস (`CONTENT_STUDIO_MEDIA_ENABLED=true`)। |
| **Security, RBAC & Observability** | ডাটাবেজ-ভিত্তিক ডাইনামিক সাইডবার মেনু, রোল ও পারমিশন সেন্টার (granular override), অডিট লগ, অ্যাক্টিভ সেশন ম্যানেজমেন্ট ও রিভোক, এরর ট্র্যাকিং (`app_errors`), ফিন্যান্সিয়াল ইন্টেগ্রিটি ভেরিফিকেশন, এবং ব্লু/গ্রিন হেলথ ওয়াচডগ ও ব্যাকআপ অটোমেশন। |

#### সীমাবদ্ধতা (Limitations / Out of Scope)
- **স্বয়ংক্রিয় পেমেন্ট গেটওয়ে (Online Payment Gateway):** গ্রাহক/রিসেলারদের অনলাইন কার্ড/MFS পেমেন্ট গেটওয়ে চার্জ প্রসেসিং এই প্ল্যাটফর্মে নেই; পেমেন্ট ও অ্যাডভান্স রেকর্ড করে রিকনসিলিয়েশন করা হয়।
- **3CX অডিও রেকর্ডিং স্বয়ংক্রিয় ট্রান্সফার:** 3CX CDR কেবল কল মেটাডেটা (ID, নম্বর, সময়, ডিউরেশন) সংরক্ষণ করে; অডিও রেকর্ডিং আলাদাভাবে `Call Recordings` মডিউল বা S3 ইমপোর্টের মাধ্যমে সংরক্ষণ করতে হয়।
- **Settlement Statement PDF:** `/api/channel-partners/.../settlement/statement/:period?format=pdf` এন্ডপয়েন্টটি এখনো JSON ফরম্যাট রিটার্ন করে; PDF এক্সপোর্ট ভবিষ্যতে যুক্ত হবে (`501`)।
- **একাধিক Worker-এ লোকাল WhatsApp সেশন:** `LocalAuth` সেশন ডিরেক্টরি এক সময়ে একটি মাত্র প্রক্রিয়ায় (`PORT=5000` প্রাইমারি অথবা আলাদা `whatsapp-worker` সার্ভিস) চালানো যায়।

### ১.৩ টার্গেট অডিয়েন্স (Target Audience)
| ব্যবহারকারী শ্রেণি | মূল কাজ |
|---|---|
| **Super Admin / Management** | পূর্ণ সিস্টেম কন্ট্রোল, পারমিশন ও মেনু ব্যবস্থাপনা, অডিট লগ, ফাইন্যান্সিয়াল অনুমোদন ও এক্সিকিউটিভ ড্যাশবোর্ড। |
| **HR & Admin Team** | কর্মী ব্যবস্থাপনা, হাজিরা ও লিভ অ্যাপ্রুভাল, উইকেন্ড ডিউটি রোস্টার, পে-রোল, নোটিশ এবং অফিসিয়াল HR লেটার তৈরি। |
| **Support Team & Field Technicians** | টিকেট তৈরি/সমাধান, 3CX কল ভেরিফিকেশন, ফিল্ড রিপোর্ট ও ফটো আপলোড, রাউটার সিঙ্ক ও SMS পাঠানো। |
| **IT & Procurement Team** | IT Asset ক্যাটালগ, ডেস্ক অ্যাসাইনমেন্ট, QR/বারকোড প্রিন্ট, ওয়ারেন্টি ও RMA ট্র্যাকিং, এবং PO ব্যবস্থাপনা। |
| **Accounts & Billing Team** | রিসেলার/চ্যানেল পার্টনার বিলিং, কমিশন, অ্যাডভান্স, Maxim সিঙ্ক, এবং মাসিক রিকনসিলিয়েশন। |
| **Channel Partners / Resellers** | `partner.speednetkhulna.com` পোর্টালের মাধ্যমে বিল, কমিশন, পেমেন্ট হিস্ট্রি, ইনভয়েস এবং ব্যান্ডউইথ রিকোয়েস্ট পরিচালনা। |
| **Developers / DevOps Engineers** | ব্যাকএন্ড API, ডাটাবেস স্কিমা, ক্রন জব, CI/CD, এবং সিকিউরিটি মেইনটেন্যান্স। |

---

## ২. সিস্টেম রিকোয়ারমেন্টস ও ইনস্টলেশন (System Requirements & Setup)

### ২.১ হার্ডওয়্যার ও সফটওয়্যার রিকোয়ারমেন্টস

#### সার্ভার ও ডেভেলপমেন্ট পরিবেশ
- **Node.js:** `>= 22.12.0` (`server/package.json` এবং CI অনুযায়ী)
- **npm:** `>= 10.x` (Node 22-এর সাথে অন্তর্ভুক্ত)
- **Database:** PostgreSQL `>= 14` (লোকাল ইনস্ট্যান্স, Cloud SQL, অথবা SSH টানেল)। প্রিভিউ মোডে `DATABASE_URL`/DB ক্রেডেনশিয়াল না থাকলে বিল্ট-ইন মক DB পুল ব্যবহার হয়।
- **Operating System:** Linux (Ubuntu 22.04+ প্রোডাকশনের জন্য সুপারিশকৃত), Windows 10/11, অথবা macOS (লোকাল ডেভেলপমেন্ট)।
- **অতিরিক্ত স্টোরেজ (ঐচ্ছিক):** Call Recordings বাল্ক ZIP ইমপোর্টের জন্য প্রাইভেট ডিরেক্টরিতে ন্যূনতম **14 GiB** ফ্রি স্পেস (`CALL_RECORDINGS_IMPORT_SCRATCH`) এবং S3-কম্প্যাটিবল অবজেক্ট স্টোরেজ।
- **ব্রাউজার সাপোর্ট:** Google Chrome, Microsoft Edge, Mozilla Firefox, অথবা Safari-এর সর্বশেষ ২টি সংস্করণ (লাইভ ক্যামেরা বারকোড স্ক্যানিংয়ের জন্য HTTPS ও `BarcodeDetector` সমর্থিত ব্রাউজার)।
- **RAM ও CPU (সুপারিশকৃত প্রোডাকশন):** ন্যূনতম 2 vCPU, 4 GB RAM (WhatsApp Worker / Puppeteer চালালে অতিরিক্ত 1–2 GB RAM সুপারিশকৃত)।

### ২.২ রিপোজিটরি কাঠামো (Repository Structure)
```text
office-speednetkhulna-com/
├── server/            # Core Express 5 REST API, Cron jobs, Biometric, 3CX CDR, Static SPA router
├── client/            # Internal Office Management SPA (office.speednetkhulna.com)
├── client-partner/    # Channel Partner Portal SPA (partner.speednetkhulna.com)
├── whatsapp-worker/   # Standalone WhatsApp automation service (Express + Puppeteer, :4010)
├── ops/               # SSH tunnel helper, pre-commit hook, deploy env example, E2E smoke tests
├── docs/              # টেকনিক্যাল ও ইউজার ডকুমেন্টেশন (Markdown)
├── .github/workflows/ # CI/CD (deploy.yml) ও Secrets scanning (secrets-scan.yml)
├── AGENTS.md          # বাধ্যতামূলক ডাটাবেজ ও Asia/Dhaka টাইমজোন ইঞ্জিনিয়ারিং নিয়মাবলি
└── .env.example       # এনভায়রনমেন্ট ভেরিয়েবল টেমপ্লেট (কোনো সিক্রেট ছাড়া)
```

### ২.৩ ধাপে ধাপে ইনস্টলেশন গাইড (Local Development Setup)

#### ধাপ ১: রিপোজিটরি ক্লোন করা
```bash
git clone https://github.com/jonyspeednet-alt/office-speednetkhulna-com.git
cd office-speednetkhulna-com
```

#### ধাপ ২: এনভায়রনমেন্ট ভেরিয়েবল কনফিগারেশন
`.env.example` কপি করে লোকালের জন্য `secrets/.env.local` (অথবা রুট `.env.local`) তৈরি করুন। **সতর্কতা:** কখনোই `.env*` বা `secrets/` গিটে কমিট করবেন না।

`server/utilities/envLoader.js` নিচের অগ্রাধিকার ক্রমে এনভায়রনমেন্ট ফাইল লোড করে:
- **Production (`APP_ENV=production` বা `NODE_ENV=production`):**
  1. `secrets/.env.production`
  2. `/var/tmp/.speednet_env`
- **Local Development:**
  1. `secrets/.env.local`
  2. `.env.local`
  3. `secrets/.env`
  4. `.env`
  5. `/var/tmp/.speednet_env`

প্রধান এনভায়রনমেন্ট ভেরিয়েবলসমূহ:
| গ্রুপ | ভেরিয়েবল | বিবরণ |
|---|---|---|
| **Core Runtime** | `NODE_ENV`, `APP_ENV`, `PORT`, `BIND_HOST`, `TRUST_PROXY` | সার্ভার রানটাইম ও পোর্ট (প্রক্সি ডিফল্ট `loopback`)। |
| **Auth & Security** | `JWT_SECRET`, `SESSION_SECRET`, `COOKIE_SECURE`, `ROUTER_VAULT_KEY` | JWT সাইনিং, কুকি সিকিউরিটি ও MikroTik পাসওয়ার্ড এনক্রিপশন কী। |
| **Database** | `DATABASE_URL`, `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_SSL`, `DB_POOL_MAX`, `STRICT_DB_TARGET` | PostgreSQL সংযোগ, SSL ও কানেকশন পুল। |
| **CORS & URLs** | `FRONTEND_URL`, `CORS_ALLOWED_ORIGINS`, `APP_PUBLIC_URL` | অনুমোদিত অরিজিন ও পাবলিক URL। |
| **Email & SMS** | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `SMS_API_TOKEN`, `SMS_SID` | ইনভয়েস/নোটিফিকেশন ইমেইল এবং SMS গেটওয়ে। |
| **Push / Firebase** | `FIREBASE_SERVICE_ACCOUNT_JSON`, `GOOGLE_APPLICATION_CREDENTIALS` | মোবাইল টেকনিশিয়ান অ্যাপে FCM পুশ নোটিফিকেশন। |
| **WhatsApp Worker** | `WHATSAPP_GROUP_NOTIFICATIONS_ENABLED`, `WHATSAPP_WORKER_API_KEY`, `WHATSAPP_WORKER_BASE_URL`, `WHATSAPP_GROUP_NAME` | WhatsApp অটোমেশন ও অ্যাপ্রুভাল কিউ। |
| **Biometric / 3CX / Maxim** | `BIOMETRIC_PUSH_ALLOWED_IPS`, `BIOMETRIC_PUSH_SECRET`, `THREECX_CDR_ENABLED`, `THREECX_CDR_HOST`, `THREECX_CDR_PORT`, `THREECX_CDR_ALLOWED_IPS`, `MAXIM_BASE_URL`, `MAXIM_USER`, `MAXIM_PASS` | ZKTeco টার্মিনাল, 3CX PBX CDR এবং Maxim বিলিং সিঙ্ক। |
| **Frontend (Vite)** | `VITE_API_URL`, `VITE_CONTENT_STUDIO_ENABLED`, `CONTENT_STUDIO_MEDIA_ENABLED` | ফ্রন্টএন্ড বিল্ড ও Content Studio ফিচার ফ্ল্যাগ। |
| **Object Storage (S3)** | `CONTENT_STUDIO_S3_ENDPOINT`, `CONTENT_STUDIO_S3_REGION`, `CONTENT_STUDIO_S3_BUCKET`, `CONTENT_STUDIO_S3_ACCESS_KEY_ID`, `CONTENT_STUDIO_S3_SECRET_ACCESS_KEY`, `CALL_RECORDINGS_S3_ENDPOINT`, `CALL_RECORDINGS_S3_REGION`, `CALL_RECORDINGS_S3_BUCKET`, `CALL_RECORDINGS_S3_ACCESS_KEY_ID`, `CALL_RECORDINGS_S3_SECRET_ACCESS_KEY` | Content Studio ও Call Recordings প্রাইভেট S3/Garage স্টোরেজ (**নোট:** এই ভেরিয়েবলগুলো এখনো `.env.example`-এ তালিকাভুক্ত নয়)। |
| **Alerting & Monitoring** | `MONITOR_WEBHOOK_URL` | ক্রিটিক্যাল এরর ও সিকিউরিটি অ্যালার্টের জন্য ঐচ্ছিক ওয়েবঅহুক URL। |
| **Mobile App Gate** | `MIN_APP_VERSION`, `LATEST_APP_VERSION`, `APP_APK_URL`, `APP_MESSAGE` | টেকনিশিয়ান মোবাইল অ্যাপ ভার্সন গেট। |

#### ধাপ ৩: ব্যাকএন্ড API চালু করা
```bash
cd server
npm install
npm run dev      # node --watch index.js (ডিফল্ট পোর্ট 5000)
```
> **স্বয়ংক্রিয় ডাটাবেজ ইনিশিয়ালাইজেশন:** সার্ভার স্টার্ট হওয়ার সময় `server/index.js` সমস্ত টেবিল এবং কলাম আইডেম্পোটেন্টভাবে (`CREATE TABLE IF NOT EXISTS`, `ADD COLUMN IF NOT EXISTS`) তৈরি ও যাচাই করে। ম্যানুয়ালি SQL রান করার প্রয়োজন নেই (বিস্তারিত `AGENTS.md` দেখুন)।

#### ধাপ ৪: অফিস ফ্রন্টএন্ড (SPA) চালু করা
```bash
cd client
npm install
npm run dev      # Vite dev server (ডিফল্ট http://localhost:5173)
```

#### ধাপ ৫: ঐচ্ছিক সাব-অ্যাপসমূহ চালু করা
```bash
# Channel Partner Portal (partner.speednetkhulna.com)
cd client-partner && npm install && npm run dev

# Standalone WhatsApp Worker (ডিফল্ট পোর্ট 4010)
cd whatsapp-worker && npm install && npm start

# Call Recordings Bulk Import Worker (সার্ভারে আলাদা প্রক্রিয়া হিসেবে)
cd server && npm run recordings:imports
```

#### ধাপ ৬: প্রি-কমিট হুক সেটআপ (ডেভেলপারদের জন্য সুপারিশকৃত)
গিটে ভুলবশত `.env` বা হার্ডকোডেড সিক্রেট কমিট হওয়া আটকাতে রিপোজিটরির প্রি-কমিট হুক ইনস্টল করুন:
```bash
# Linux / macOS / Git Bash
cp ops/pre-commit-hook.sh .git/hooks/pre-commit && chmod +x .git/hooks/pre-commit

# Windows (PowerShell)
powershell -ExecutionPolicy Bypass -File ops/install-hooks.ps1
```
অতিরিক্ত কনফিগারেশন টেমপ্লেট:
- **ডিপ্লয় কনফিগ:** `ops/deploy.env.example` (SSH ক্রেডেনশিয়াল, `REMOTE_ROOT`, `WHATSAPP_WORKER_API_KEY`)
- **মনিটরিং কনফিগ:** `server/scripts/monitor.env.example` (`MONITOR_BASE_URL`, `WATCHDOG_FAIL_THRESHOLD`, `MONITOR_WEBHOOK_URL`)

#### ধাপ ৭: প্রোডাকশন বিল্ড ও রান
```bash
# Office SPA বিল্ড
cd client && npm run build

# Partner Portal SPA বিল্ড
cd client-partner && npm run build

# প্রোডাকশন সার্ভার স্টার্ট (হোস্টনেম অনুযায়ী Office বা Partner SPA সার্ভ করে)
cd server && npm start
```

> **হেলথ চেক এন্ডপয়েন্ট:**  
> - Liveness: `GET /api/health/live` বা `GET /api/health`  
> - Readiness (DB + Auth schema যাচাই): `GET /api/health/ready` (60 req/min/IP লিমিটেড)

---

## ৩. সিস্টেম আর্কিটেকচার ও ডিজাইন (System Architecture & Design)

### ৩.১ হাই-লেভেল আর্কিটেকচার ডায়াগ্রাম

```mermaid
flowchart TB
    subgraph Clients["ক্লায়েন্ট লেয়ার (Frontend & Devices)"]
        OfficeUI["Office Portal SPA\noffice.speednetkhulna.com\n(React 18 + Vite)"]
        PartnerUI["Partner Portal SPA\npartner.speednetkhulna.com\n(React 18 + Vite)"]
        MobileApp["SpeedNet Technician App\n(Expo / React Native)"]
        ZKTeco["ZKTeco Biometric\nTerminals (/iclock/*)"]
        PBX["3CX PBX Server\n(TCP CDR Stream)"]
        QRScanner["Public QR Scanner\n(/asset-track/:token)"]
    end

    subgraph Proxy["রিভার্স প্রক্সি ও সিকিউরিটি"]
        Nginx["Nginx / Load Balancer\n(HTTPS, Host Routing)"]
    end

    subgraph Backend["ব্যাকএন্ড লেয়ার (server/ - Node.js & Express 5)"]
        API["Core REST API & Middleware\n(Helmet, CORS, Rate Limit,\nJWT Auth, RBAC, Audit Log)"]
        HostRouter["Host-Based Static Router\n(partner.* -> client-partner/dist\nothers -> client/dist)"]
        BioHandler["Biometric Push Receiver\n(/iclock/cdata, getrequest, devicecmd)"]
        CdrReceiver["3CX CDR TCP Receiver\n(Private IP Allowlist)"]
        CronJobs["Scheduled Cron Jobs\n(Primary Instance: PORT 5000 / 5002)"]
    end

    subgraph Workers["ব্যাকগ্রাউন্ড ওয়ার্কার"]
        WAWorker["WhatsApp Worker (:4010)\n(whatsapp-web.js + Puppeteer)"]
        RecWorker["Call Recording Import Worker\n(ZIP Stream -> S3)"]
    end

    subgraph Data["ডাটা ও স্টোরেজ লেয়ার"]
        PG[("PostgreSQL Database\n(Idempotent Auto-Schema)")]
        Uploads["Hardened /uploads Storage\n(NID & Private Dir Gate)"]
        S3[("S3 Object Storage\n(Call Recordings / Media)")]
    end

    subgraph External["থার্ড-পার্টি সার্ভিস"]
        MikroTik["MikroTik Routers\n(RouterOS API)"]
        Maxim["Maxim Billing System\n(AJAX Sync)"]
        SMTP["SMTP Email & SMS Gateway"]
        FCM["Firebase Cloud Messaging"]
        GSheets["Google Sheets Webhook"]
    end

    OfficeUI & PartnerUI & QRScanner --> Nginx
    MobileApp --> Nginx
    Nginx --> API
    Nginx --> HostRouter
    ZKTeco --> BioHandler
    PBX --> CdrReceiver
    API --> PG
    BioHandler --> PG
    CdrReceiver --> PG
    API --> Uploads
    API --> S3
    RecWorker --> PG
    RecWorker --> S3
    API --> WAWorker
    CronJobs --> PG
    CronJobs --> MikroTik
    CronJobs --> Maxim
    API --> SMTP
    API --> FCM
    GSheets --> API
```

### ৩.২ অটোমেটেড ক্রন জবস (Scheduled Cron Jobs)
ডুপ্লিকেট এক্সিকিউশন এড়াতে ক্রন জবগুলো শুধুমাত্র প্রাইমারি ইনস্ট্যান্সে (`PORT=5000` লোকাল বা `PORT=5002` প্রোডাকশন) চলে (`Asia/Dhaka` টাইমজোন):

| ক্রন ফাইল | সিডিউল | কাজ |
|---|---|---|
| `maximSyncCron.js` | প্রতি মাসের ১ তারিখ রাত `00:30` | পূর্ববর্তী মাসের Maxim কাস্টমার ও পেমেন্ট স্ন্যাপশট সিঙ্ক (২৪ মাসের রিটেনশন)। |
| `reconciliationCron.js` | প্রতি মাসের ৫ তারিখ সকাল `09:00` | মাসিক চ্যানেল পার্টনার রিকনসিলিয়েশন প্রসেস। |
| `mikrotikSupportSyncCron.js` | প্রতি `10` মিনিট পরপর | সাপোর্ট রাউটার থেকে নেটওয়ার্ক কাস্টমার ডেটা সিঙ্ক। |
| `loginVelocityAlertCron.js` | প্রতি `5` মিনিট পরপর | সন্দেহজনক লগইন অ্যাক্টিভিটি বা ভেলোসিটি অ্যালার্ট মনিটরিং। |
| `auditLogCleanupCron.js` | প্রতিদিন রাত `00:20` | পুরনো অডিট লগ ক্লিনআপ। |
| `errorLogCleanupCron.js` | প্রতিদিন রাত `00:45` | পুরনো `app_errors` ক্লিনআপ। |
| `whatsappJobCleanupCron.js` | প্রতিদিন রাত `01:00` | সম্পন্ন/পুরনো WhatsApp ওয়ার্কার জব ক্লিনআপ। |

### ৩.২.১ ব্লু/গ্রিন PM2 আর্কিটেকচার ও কোর মিডলওয়্যারসমূহ
- **ডুয়াল-ইনস্ট্যান্স PM2:** প্রোডাকশনে দুটি API ইনস্ট্যান্স চলে — `office-api-a` (`PORT=5002`, প্রাইমারি ক্রন ও WhatsApp মালিক) এবং `office-api-b` (`PORT=5003`)। ডাউনটাইম ছাড়া রিস্টার্ট/সুইচের জন্য `server/scripts/switch_api_upstream.sh 5002|5003` ব্যবহৃত হয়।
- **বাংলাদেশি মোবাইল ISP CORS সমাধান (`server/config/cors.js`):** কিছু মোবাইল ISP (GP/BL) `speednetkhulna.com` SNI/Host ড্রপ করায় ব্রাউজারে trailing root dot (`https://office.speednetkhulna.com.`) অ্যাক্সেস সমর্থনের জন্য অরিজিন নরমালাইজেশন যুক্ত আছে; কোনো ওয়াইল্ডকার্ড সাবডোমেইন অ্যালাউ করা হয় না।
- **১২টি সিকিউরিটি ও স্কোপ মিডলওয়্যার (`server/middleware/`):** `index.js` (Helmet/CSP/CORS/Uploads gate), `auth.js` (JWT + `token_version` + ক্রস-ওয়ার্কার রিভোকেশন), `partnerAuth.js` (`partner_token` ও পার্টনার টাইপ গেট), `checkPermission.js` (RBAC), `biometricAuth.js` (ADMS SN + IP/Secret + timing-safe compare), `nidAccess.js` (NID স্ক্যান প্রাইভেসি), `reconciliationLock.js` (মাসিক আর্থিক লক — fail-closed), `supportOfficeScope.js` (অফিস-ভিত্তিক টিকেট স্কোপ), `technicianScope.js` (নিজস্ব টিকেট স্কোপ), `appVersionGate.js` (মোবাইল অ্যাপ ভার্সন গেট — `426`), `heavyLimiter.js` (ভারী এক্সপোর্ট/সিঙ্ক রেট লিমিট), এবং `uploadMiddleware.js` (magic-byte ভ্যালিডেশন)।
- **Google Sheets SSRF সুরক্ষা (`server/services/googleSheetsService.js`):** কেবল `https://docs.google.com` ও `spreadsheets.google.com` অ্যালাউড, ১৫ সেকেন্ড টাইমআউট ও সর্বোচ্চ `5 MB` রেসপন্স সীমা।

### ৩.৩ ডাটাবেস স্কিমা ও ER ডায়াগ্রাম (Database Schema)

ডাটাবেসে ৬০+ টেবিল রয়েছে যা ডোমেইন অনুযায়ী `server/utilities/*Init.js` ও কন্ট্রোলার ইনیشিয়ালাইজার দ্বারা স্বয়ংক্রিয়ভাবে (`CREATE TABLE IF NOT EXISTS`) তৈরি হয়।

#### (ক) কোর অথেনটিকেশন, RBAC ও সিস্টেম লগ ER ডায়াগ্রাম
```mermaid
erDiagram
    roles ||--o{ users : "assigns role_id"
    users ||--o{ user_sessions : "has active"
    users ||--o{ audit_logs : "performs"
    users ||--o{ employee_profile_history : "tracks"
    users ||--o{ office_notices : "creates"
    office_notices ||--o{ office_notice_reads : "acknowledged by"
    users ||--o{ office_notice_reads : "reads"

    users {
        int id PK
        uuid public_id UK
        string employee_id
        string full_name
        string phone
        string email
        int role_id FK
        string status
        int token_version
        bool must_change_password
        timestamptz last_login_at
    }
    roles {
        int id PK
        string name
        jsonb permissions
    }
    user_sessions {
        string session_id PK
        int user_id FK
        bool revoked
        timestamptz last_seen_at
    }
    audit_logs {
        int id PK
        int user_id FK
        string action
        string route_path
        string ip_address
        timestamptz created_at
    }
```

#### (খ) সাপোর্ট টিকেটিং ও নেটওয়ার্ক অপারেশনস ER ডায়াগ্রাম
```mermaid
erDiagram
    mikrotik_routers ||--o{ network_customers : "syncs"
    network_customers ||--o{ support_tickets : "raises"
    support_categories ||--o{ support_tickets : "categorizes"
    support_tickets ||--o{ support_ticket_events : "logs"
    support_tickets ||--o{ support_ticket_comments : "contains"
    support_tickets ||--o{ ticket_attachments : "attaches"
    support_tickets ||--o{ ticket_work_reports : "records"
    support_tickets ||--o{ support_3cx_calls : "links"
    support_tickets ||--o{ support_verifications : "verifies"
    support_verifications ||--o{ support_verification_revisions : "revises"
    support_tickets ||--o{ support_verification_call_attempts : "attempts"
    support_operation_teams ||--o{ support_daily_team_rosters : "scheduled in"
```

#### (গ) IT Asset ও ডেস্ক ম্যানেজমেন্ট ER ডায়াগ্রাম
```mermaid
erDiagram
    asset_offices ||--o{ asset_desks : "contains"
    asset_desks ||--o{ asset_desk_assignments : "assigns"
    asset_categories ||--o{ assets : "classifies"
    asset_vendors ||--o{ assets : "supplies"
    asset_vendors ||--o{ it_products : "supplies"
    assets ||--o{ asset_components : "has parts"
    assets ||--o{ asset_movements : "moves"
    assets ||--o{ asset_warranties : "covered by"
    assets ||--o{ asset_issues : "reports"
    assets ||--o{ asset_repairs : "repairs"
    assets ||--o{ asset_replacements : "replaces"
    asset_stock_items ||--o{ asset_stock_movements : "tracks"
```

#### (ঘ) চ্যানেল পার্টনার বিলিং ও রিকনসিলিয়েশন ER ডায়াগ্রাম
```mermaid
erDiagram
    resellers ||--o{ channel_partner_users : "manages"
    resellers ||--o{ channel_user_payments : "collects"
    resellers ||--o{ channel_partner_advances : "receives"
    resellers ||--o{ billing_reconciliation_logs : "reconciles"
    resellers ||--o{ channel_commission_logs : "earns"
    resellers ||--o{ channel_commission_payments : "settled via"
    resellers ||--o{ maxim_sync_logs : "syncs"
    resellers ||--o{ reseller_financial_audit_logs : "immutable audit"
    channel_products ||--o{ channel_user_product_usage : "used in"
```

#### অন্যান্য গুরুত্বপূর্ণ টেবিলসমূহ
- **HR ও পে-রোল:** `employee_salaries`, `payroll_runs`, `payroll_items`, `weekend_duty_roster`, `weekend_duty_notice_meta`, `weekend_duty_name_prefs`, `missing_out_requests`, `biometric_pending_devices`, `employee_of_the_month_awards`, `salary_increments`, `department_changes`, `promotions`, `pips`, `punishments`, `noc_letters`, `experience_certificates`, `no_dues_certificates`.
- **বিলিং রুলস ও প্রকিউরমেন্ট:** `reseller_billing_rules` (`discount_fixed` ও `bw_billable` রুল; সফট-ডিলিট অনলি — বিস্তারিত `docs/RECURRING_BILLING_RULES_PLAN.md`), `purchase_orders`, `purchase_order_items`, `marketing_routes`, `marketing_visits`, `marketing_targets`, `office_work_kpi_targets`, `partner_onboardings`, `partner_onboarding_approvals`.
- **কমিউনিকেশন ও মিডিয়া:** `sms_templates`, `sms_logs`, `sms_rate_counters`, `device_tokens`, `whatsapp_worker_jobs`, `whatsapp_worker_state`, `whatsapp_worker_sessions`, `call_recordings`, `call_recording_imports`, `content_studio_records`, `content_studio_media`, `content_studio_uploads`, `login_rate_limits`, `app_errors`.

### ৩.৪ স্ট্যান্ডার্ড টেক স্ট্যাক (Tech Stack)

| লেয়ার | প্রযুক্তি ও লাইব্রেরি |
|---|---|
| **Backend API (`server/`)** | Node.js `>=22.12`, Express `5.3`, PostgreSQL (`pg 8.23`), `jsonwebtoken`, `bcryptjs`, `helmet`, `express-rate-limit`, `cors`, `compression`, `multer`, `sharp`, `pdfkit`, `xlsx`, `yauzl`, `adm-zip`, `node-cron`, `nodemailer`, `firebase-admin`, `@aws-sdk/client-s3`, `ssh2`, `whatsapp-web.js` |
| **Office Portal (`client/`)** | React `18.2`, Vite `5.4`, React Router `6`, `@tanstack/react-query`, Axios, Bootstrap `5.3`, React-Bootstrap, Chart.js (`react-chartjs-2`), `@fullcalendar/react`, `exceljs`, `xlsx`, `html2canvas`, `react-qr-code`, `react-hot-toast`, `sweetalert2`, `sortablejs`, `moment` |
| **Partner Portal (`client-partner/`)** | React `18.2`, Vite `6.4`, React Router `7`, Axios, Bootstrap `5.3`, `html2canvas` |
| **WhatsApp Worker (`whatsapp-worker/`)** | Node.js `>=22.12`, Express `4.21`, `whatsapp-web.js`, `puppeteer`, `qrcode-terminal` |
| **Testing & CI/CD** | Node built-in test runner (`node --test`), Vitest, ESLint, GitHub Actions (`deploy.yml`, `secrets-scan.yml`) |

### ৩.৫ `Asia/Dhaka` টাইমজোন ও ডাটা সেফটি নিয়মাবলি (`AGENTS.md`)
- সার্ভার এবং ক্লায়েন্টের সমস্ত ক্যালেন্ডার ডেট অপারেশন **`Asia/Dhaka` (UTC+6)** অনুযায়ী সম্পন্ন হয়।
- কখনো `toISOString().slice(0, 10)` বা UTC getter (`getUTCDate()`) ব্যবহার করে স্থানীয় তারিখ নির্ণয় করা হয় না (যাতে মধ্যরাতে ১ দিন পিছিয়ে যাওয়ার বাগ না ঘটে)।
- ডাটাবেজ স্কিমা পরিবর্তন সর্বদা **Zero-Manual-Step, Idempotent, এবং Zero-Data-Loss** নীতিতে হয় (কোনো টেবিল/কলাম ড্রপ বা ডেটা ওভাররাইট করা হয় না)।

### ৩.৬ বাহ্যিক সার্ভিস ইন্টিগ্রেশন, UI/লোকালাইজেশন ও সাব-মডিউল কাঠামো

#### ক. বাহ্যিক সার্ভিস ও ট্রান্সপোর্ট স্পেসিফিকেশন
| সার্ভিস / মডিউল | মূল প্রোটোকল ও নিরাপত্তা আচরণ |
|---|---|
| **SMS Gateway (SSL Wireless)** (`server/utilities/smsService.js`) | এন্ডপয়েন্ট: `https://smsplus.sslwireless.com/api/v3/send-sms` এবং `/balance`। `SMS_API_TOKEN` না থাকলে fail-closed (পাঠায় না)। ডিফল্ট `SMS_SID`: `SPEEDNET`। ৫ মিনিটের ব্যালেন্স ক্যাশ (ট্রানজিয়েন্ট ফেইলিউরে stale মান পরিবেশন), ১৫ সেকেন্ড টাইমআউট, MSISDN নরমালাইজেশন (`880...`), সর্বোচ্চ ১,০০০ অক্ষরের মেসেজ, এবং `sms_logs` টেবিলে লগ। |
| **Dual Push Notifications** (`server/utilities/pushService.js`) | `device_tokens` টেবিল থেকে টোকেন নিয়ে **`ExponentPushToken*`** টোকেনের জন্য **Expo Push API** (`https://exp.host/--/api/v2/push/send`) এবং অন্যান্য টোকেনের জন্য **Firebase Cloud Messaging (FCM)** (`firebase-admin` v12+ modular API; `FIREBASE_SERVICE_ACCOUNT_JSON` বা `GOOGLE_APPLICATION_CREDENTIALS`) ব্যবহার করে। শুধু অকার্যকর FCM টোকেন (`messaging/invalid-registration-token`, `messaging/registration-token-not-registered`) স্বয়ংক্রিয়ভাবে মুছে ফেলা হয়; Expo টোকেন কখনো FCM হিসেবে সুইপ হয় না। ১৫ সেকেন্ড টাইমআউট; FCM ক্রেডেনশিয়াল না থাকলে সাইলেন্ট স্কিপ করে। |
| **Private S3 / Object Storage** (`server/services/contentStudioObjects.js`) | `forcePathStyle: true`। লুপব্যাক (`localhost`, `127.0.0.1`, `::1`) ছাড়া অন্য সব হোস্টে **HTTPS বাধ্যতামূলক**। এন্ডপয়েন্ট URL-এ ক্রেডেনশিয়াল, কোয়েরি প্যারামিটার, ফ্র্যাগমেন্ট বা সাব-পাথ নিষিদ্ধ। ডিফল্ট বাকেট: `office-content-studio` ও `office-call-recordings` (ডিফল্ট রিজিয়ন: `garage`)। |
| **Alert Webhook Notifier** (`server/utilities/alertNotifier.js`) | `MONITOR_WEBHOOK_URL` কনফিগার করা থাকলে Slack/Discord/Telegram/n8n-কম্প্যাটিবল JSON অ্যালার্ট পাঠায়। এরর বার্স্ট ঠেকাতে প্রতি কী-তে **৬০ সেকেন্ড ডিডুপ্লিকেশন কুলডাউন** (সর্বোচ্চ ৫০০ ট্র্যাকড কী) ও ৩ সেকেন্ড অ্যাবর্ট টাইমআউট। |

#### খ. UI, লোকালাইজেশন, থিম ও সার্ভার-সাইড PDF ফন্ট
- **দ্বিভাষিক ইন্টারফেস (EN/BN i18n):** `client/src/i18n/` (`index.js`, `translations.js`) এর মাধ্যমে বাংলা ও ইংরেজি UI টেক্সট পরিচালিত হয়।
- **Light / Dark থিম ডিজাইন টোকেন:** `client/src/styles/tokens.css`-এ `[data-theme='dark']` ও Bootstrap CSS ভেরিয়েবল ব্রিজ রয়েছে; পুরো অ্যাপে একক টোকেন সিস্টেম ও বাংলা ফন্ট স্ট্যাক (`Hind Siliguri`, `Noto Sans Bengali`) ব্যবহৃত হয়।
- **বান্ডেলকৃত বাংলা PDF ফন্ট (`server/assets/fonts/`):** `HindSiliguri-Regular.ttf`, `HindSiliguri-Bold.ttf`, `NotoSansBengali-Regular.ttf`, এবং `NotoSansBengali-Bold.ttf`।

#### গ. Channel Partner Portal (`client-partner/`) পেজ ও রোল গেটিং
- **পেজসমূহ (`client-partner/src/pages/`):** `Login.jsx`, `Dashboard.jsx`, `CommissionDashboard.jsx` (ড্যাশবোর্ডের ভেতর চ্যানেল/ম্যাক পার্টনার ভিউ), `RequestNew.jsx`, `RequestEdit.jsx`, `History.jsx`, `PaymentHistory.jsx`, `Invoice.jsx` (+ `invoice.css`), এবং `Settings.jsx`।
- **রাউট গার্ড (`client-partner/src/App.jsx`):**
  - `Protected` — লগইন ছাড়া `/login`-এ রিডাইরেক্ট করে।
  - `MustChangePassword` — টেম্পোরারি/লেগ্যাসি পাসওয়ার্ডযুক্ত রিসেলারকে (`must_change_password`) `/settings`-এ রিডাইরেক্ট করে বাধ্যতামূলক পাসওয়ার্ড পরিবর্তন নিশ্চিত করে।
  - `DistributionOnly` — `channel_partner` এবং `mac_partner` টাইপের পার্টনারদের `/request/*`, `/history` ও `/invoice/:id` থেকে `/` ড্যাশবোর্ডে রিডাইরেক্ট করে (read-only কমিশন ও পেমেন্ট হিস্ট্রি স্কোপ)।

#### ঘ. কন্ট্রোলার ও সিড সাব-মডিউল কাঠামো
- `server/controllers/reseller/` (**১৫টি ফাইল**): `bandwidth`, `billing`, `billingRules`, `dbSetup`, `details`, `invoice`, `partnerReport`, `profile`, `rateChange`, `retroactiveCorrection`, `service`, `sheets`, `status`, `update`, `utils`
- `server/controllers/channelPartner/` (**৩টি ফাইল**): `advances`, `helpers`, `legacyReconciliation`
- `server/controllers/partner/` (**৬টি ফাইল**): `authController`, `commissionController`, `dashboardController`, `invoiceController`, `requestController`, `settingsController`
- `server/data/deskSeedData.js`: অফিস ডেস্ক ও IT Asset সিড ডেটা

---

## ৪. এপিআই ডকুমেন্টেশন (API Documentation)

### ৪.১ বেস URL ও রেসপন্স ফরম্যাট
- **Local Base URL:** `http://localhost:5000/api`
- **Production Base URL:** `https://office.speednetkhulna.com/api` (Partner Portal: `https://partner.speednetkhulna.com/api/partner`)
- **JSON Request Size Limit:** সর্বোচ্চ `2mb` (ফাইল আপলোড `multipart/form-data` বা স্ট্রিমিং)।

#### স্ট্যান্ডার্ড সফল রেসপন্স (Success Response)
```json
{
  "success": true,
  "data": {},
  "meta": {}
}
```
#### স্ট্যান্ডার্ড এরর রেসপন্স (Error Response)
```json
{
  "success": false,
  "message": "Human-readable error message"
}
```

### ৪.২ অথেনটিকেশন পদ্ধতি (Authentication)
- **Office API:** JWT (`HS256`) টোকেন। প্রথমে `Authorization: Bearer <token>` হেডার এবং পরে `token` (`HttpOnly`) কুকি চেক করা হয়।
- **Partner API:** আলাদা `partner_token` কুকি/টোকেন (`requirePartner` মিডলওয়্যার)।
- **Session Invalidation:** প্রতিটি ইউজার ও রিসেলারের `token_version` এবং `user_sessions.revoked` ডাটাবেজে যাচাই করা হয়, ফলে পাসওয়ার্ড পরিবর্তন বা লগআউট করলে পুরনো টোকেন তাৎক্ষণিকভাবে বাতিল হয়।
- **Biometric Endpoints (`/iclock/*`):** IP allowlist/secret এবং রেজিস্টার্ড Serial Number (`SN`) দিয়ে যাচাই করা হয়।
- **WhatsApp Worker Endpoints (`/api/internal/whatsapp-worker/*`):** `WHATSAPP_WORKER_API_KEY` দিয়ে অথেনটিকেট করা হয়।

### ৪.৩ সাধারণ HTTP এরর কোডসমূহ
| কোড | অর্থ | সাধারণ কারণ |
|---|---|---|
| `400` | Bad Request | ভুল ইনপুট প্যারামিটার, ভ্যালিডেশন ফেইল, বা ক্রস-ডেস্ক লক ভায়োলেশন। |
| `401` | Unauthorized | টোকেন নেই, মেয়াদ শেষ, বা `token_version` বাতিল হয়েছে। |
| `403` | Forbidden | প্রয়োজনীয় RBAC পারমিশন নেই, CORS ব্লক, বা টেম্পোরারি পাসওয়ার্ড পরিবর্তন বাধ্যতামূলক। |
| `404` | Not Found | নির্ধারিত রিসোর্স বা এন্ডপয়েন্ট পাওয়া যায়নি। |
| `409` | Conflict | ডুপ্লিকেট রেকর্ড (যেমন: একই Desk Code বা ডুপ্লিকেট অডিও SHA-256)। |
| `413` | Payload Too Large | অনুমোদিত সাইজ সীমা অতিক্রম করেছে (যেমন: ইমেজ > 5MB, অডিও > 256MB)। |
| `415` | Unsupported Media Type | অসমর্থিত ফাইল ফরম্যাট। |
| `423` | Locked | Content Studio-তে লকড মাসের পোস্টে মিডিয়া আপলোড চেষ্টা। |
| `426` | Upgrade Required | মোবাইল টেকনিশিয়ান অ্যাপের ভার্সন `MIN_APP_VERSION`-এর নিচে (`X-App-Version`)। |
| `429` | Too Many Requests | রেট লিমিট অতিক্রম করেছে (`Retry-After` হেডারসহ)। |
| `500` | Internal Server Error | অপ্রত্যাশিত সার্ভার এরর (প্রোডাকশনে ডিটেইল হাইড থাকে)। |
| `503` | Service Unavailable | ডাটাবেজ বা Auth Schema রেডি হয়নি। |

### ৪.৪ প্রধান এপিআই এন্ডপয়েন্ট তালিকা

#### ক. পাবলিক ও হেলথ এন্ডপয়েন্ট (No Auth Required)
| মেথড | এন্ডপয়েন্ট | বিবরণ | রেট লিমিট |
|---|---|---|---|
| `GET` | `/api/health`, `/api/health/live` | লাইভনেস চেক | - |
| `GET` | `/api/health/ready` | DB ও Auth readiness চেক | 60 req/min/IP |
| `GET` | `/api/public/assets/track/:token` | UUID `public_id` দিয়ে QR স্ক্যান ভেরিফিকেশন | 30 req/min/IP |
| `GET` | `/api/public/employees/by-public-id/:public_id` | পাবলিক এমপ্লয়ি প্রোফাইল (সিকোয়েনশিয়াল ID নিষিদ্ধ) | 30 req/min/IP |
| `GET` | `/api/approvals/public/:id` | পাবলিক লিভ অ্যাপ্রুভাল লেটার ভিউ | `publicLetterLimiter` |

#### খ. অথেনটিকেশন ও প্রেসেন্স (`/api/auth`)
| মেথড | এন্ডপয়েন্ট | অথ / পারমিশন | বিবরণ |
|---|---|---|---|
| `POST` | `/api/auth/login` | Public | লগইন (`identifier`, `password`)। |
| `POST` | `/api/auth/logout` | Auth | বর্তমান সেশন লগআউট। |
| `POST` | `/api/auth/logout-all` | Auth | সব ডিভাইস থেকে লগআউট। |
| `GET` | `/api/auth/me` | Auth | বর্তমান লগইন করা ইউজারের তথ্য ও পারমিশন। |
| `POST` | `/api/auth/change-password` | Auth | পাসওয়ার্ড পরিবর্তন (5 fails / 15 min)। |
| `POST` | `/api/auth/refresh` | Auth | টোকেন রিফ্রেশ (30 / 15 min)। |
| `POST` | `/api/auth/unlock-login` | `p_manage_users` | লকড অ্যাকাউন্ট/IP আনলক। |
| `POST` | `/api/auth/heartbeat` | Auth (RAM cache) | অনলাইন প্রেসেন্স হার্টবিট। |
| `POST` | `/api/auth/presence-offline` | Auth | অফলাইন মার্ক করা। |

**উদাহরণ — Login Request (`POST /api/auth/login`):**
```json
{
  "identifier": "017XXXXXXXX",
  "password": "<your-password>"
}
```
> **রেট লিমিটিং:** শেয়ার্ড অফিস NAT-এ সবার ব্লক হওয়া এড়াতে ২-মাত্রিক লিমিটার ব্যবহার করা হয় — প্রতি অ্যাকাউন্টে সর্বোচ্চ **5টি ব্যর্থ চেষ্টা / 15 মিনিট** এবং প্রতি IP-তে **60টি ব্যর্থ চেষ্টা / 15 মিনিট**।

#### গ. এমপ্লয়ি, হাজিরা, ছুটি ও পে-রোল
| গ্রুপ | মেথড ও এন্ডপয়েন্ট | বিবরণ |
|---|---|---|
| **Employees (`/api/employees`)** | `GET /`, `POST /`, `GET /:id`, `PUT /:id`, `PATCH /:id/status`, `POST /:id/reset-password`, `GET /next-id`, `GET /departments`, `GET /presence`, `GET /:id/history`, `GET /:id/biometric-pin/reveal` | কর্মী প্রোফাইল, স্ট্যাটাস, পাসওয়ার্ড রিসেট, ছবি/NID আপলোড (≤5 MB)। |
| **Attendance (`/api/attendance`)** | `GET /daily-summary`, `GET /monthly-matrix`, `GET /my-attendance`, `POST /my-attendance/:id/reason`, `GET /my-missing-out`, `POST /my-missing-out/:summaryId/request`, `POST /adjust`, `GET /late-approvals`, `POST /late-approvals/:id/approve`, `GET /missing-out-requests`, `POST /missing-out-requests/:id/review` | দৈনিক/মাসিক হাজিরা, লেট রিজন, মিসিং আউট-পাঞ্চ ও অ্যাডজাস্টমেন্ট। |
| **Door & Devices** | `GET /api/attendance/raw-logs`, `POST /api/attendance/remote-unlock`, `GET/POST /api/attendance/devices`, `PATCH/DELETE /api/attendance/devices/:id`, `GET /api/attendance/pending-devices`, `POST /api/attendance/pending-devices/:id/approve`, `POST /api/attendance/device-command` | ডোর অ্যাক্সেস লগ, রিমোট আনলক ও ZKTeco ডিভাইস ম্যানেজমেন্ট। |
| **Weekend Roster** | `GET /api/attendance/weekend-duty-roster`, `GET /history`, `PUT /`, `PUT /month`, `PUT /notice-meta`, `POST /copy` | শুক্রবার/সাপ্তাহিক ডিউটি রোস্টার পরিচালনা। |
| **Leaves** | `GET /api/leaves`, `PUT /api/leaves/:id/status`, `PATCH /api/leaves/:id/end-date`, `POST /api/leaves/apply`, `GET /api/leaves/form-data`, `GET /api/my-leaves`, `GET /api/my-leaves/summary?year=YYYY`, `PUT/DELETE /api/my-leaves/:id`, `GET /api/calendar/events` | ছুটি আবেদন, অনুমোদন, আর্লি রিটার্ন ও লিভ ক্যালেন্ডার। |
| **Entitlements & Reports** | `GET/POST /api/entitlements`, `POST /api/entitlements/bulk`, `POST /api/entitlements/copy-year`, `PUT/DELETE /api/entitlements/:id`, `GET /api/reports/leave-summary` | বাৎসরিক ছুটি বরাদ্দ ও রিপোর্ট। |
| **Payroll (`/api/payroll`)** | `GET /salary`, `PUT /salary/:userId`, `GET /preview`, `POST /calculate`, `POST /finalize`, `GET /runs`, `GET /runs/:month`, `GET /payslip/:userId` | বেতন কাঠামো, মাসিক রান, ফাইনালাইজ ও পে-স্লিপ। |

#### ঘ. ZKTeco Biometric ADMS Push (`/iclock/*`)
- `ALL /iclock/cdata` — হ্যান্ডশেক ও হাজিরা পাঞ্চ পুশ (5MB প্লেইন টেক্সট লিমিট)
- `ALL /iclock/getrequest` — সার্ভার থেকে পেন্ডিং কমান্ড সংগ্রহ
- `ALL /iclock/devicecmd` — কমান্ড এক্সিকিউশন ফলাফল রিপোর্ট

#### ঙ. সাপোর্ট টিকেট, 3CX, SMS ও MikroTik (`/api/support`)
| বিভাগ | মেথড ও এন্ডপয়েন্ট | বিবরণ |
|---|---|---|
| **Tickets** | `GET /dashboard`, `GET /tickets`, `GET /tickets/export`, `GET /tickets/my-summary`, `POST /tickets`, `GET/PATCH/DELETE /tickets/:id`, `POST /tickets/:id/revert`, `GET /tickets/:id/live-status`, `POST /tickets/:id/call-handoffs`, `GET/POST /tickets/:id/comments`, `GET/POST /tickets/:id/attachments`, `GET /tickets/:id/attachments/:file` | টিকেট ব্যবস্থাপনা, লাইভ স্ট্যাটাস, 3CX কল হ্যান্ডঅফ ও ফটো অ্যাটাচমেন্ট (≤5 MB)। |
| **Work Reports & Mobile** | `POST /tickets/:id/reports`, `PATCH /tickets/:id/reports/:reportId`, `GET /app-config`, `POST/DELETE /device-token` | টেকনিশিয়ান ওয়ার্ক রিপোর্ট, ভার্সন গেট ও FCM টোকেন রেজিস্ট্রেশন। |
| **Operations & Reports** | `GET /reports/technician-register`, `/export`, `GET /reports/heatmap`, `/export`, `GET /reports/repeat-support`, `/export`, `GET /operations/closing-dashboard`, `/export`, `GET/POST/PATCH/DELETE /operations/teams`, `PUT /operations/rosters`, `POST /operations/rosters/copy-previous`, `PUT /operations/closing-log` | টিম ডিপ্লয়মেন্ট, হিটম্যাপ, রিপিট সাপোর্ট ও ডেইলি ক্লোজিং ড্যাশবোর্ড। |
| **Verification Calls** | `POST /verification`, `GET /verification-calls/queue`, `GET /verification-calls/report`, `GET /verification-calls/analytics`, `/export`, `/export-xlsx`, `POST /verification-calls/tickets/:id/attempts`, `PATCH /verification-calls/tickets/:id/attempts/:attemptId` | কল ভেরিফিকেশন কিউ ও অ্যানালিটিক্স। |
| **SMS & WhatsApp** | `GET/POST/PUT/PATCH/DELETE /sms-templates`, `POST /send-sms`, `GET /sms-balance`, `GET /sms-logs`, `GET /whatsapp/sessions`, `POST /whatsapp/reconnect`, `POST /whatsapp/disconnect` | SMS টেমপ্লেট, সেন্ডিং, লগ ও WhatsApp সেশন কন্ট্রোল। |
| **MikroTik Routers** | `POST /mikrotik/sync`, `GET /mikrotik/sync-runs`, `GET/POST /mikrotik/routers`, `GET/PUT/PATCH/DELETE /mikrotik/routers/:id`, `POST /mikrotik/routers/:id/test`, `POST /mikrotik/routers/:id/sync` | রাউটার ইনভেন্টরি (পাসওয়ার্ড এনক্রিপ্টেড থাকে, কখনো API-তে এক্সপোজ হয় না)। |

#### চ. IT Assets, Inventory & Procurement
| গ্রুপ | প্রধান এন্ডপয়েন্ট | বিবরণ |
|---|---|---|
| **IT Assets (`/api/it-products`)** | `GET/POST /`, `GET/PUT/DELETE /:id`, `GET/POST/PUT/DELETE /categories`, `GET/POST/DELETE /brands`, `GET /vendors/purchases`, `GET/POST/PUT/DELETE /vendors` | IT প্রোডাক্ট ক্যাটালগ, ক্যাটাগরি, ব্র্যান্ড ও ভেন্ডর লিস্ট। |
| **Asset Management (`/api/assets`)** | `GET /summary`, `GET /reports`, `GET /masters`, `GET /track?code=...`, `GET/POST /`, `PUT/DELETE /:id`, `POST /:id/move`, `GET/POST /offices`, `POST /desks`, `PUT /desks/:id`, `POST /desks/:id/assign-assets`, `GET /desks/:id/history`, `GET/POST /:id/components`, `PUT /components/:componentId`, `POST /components/:componentId/replace`, `GET/POST /warranties`, `GET/POST/PATCH /issues`, `GET/POST /repairs`, `GET/POST /replacements`, `GET/POST/PUT /stock-items`, `GET/POST /stock-movements`, `GET /movements` | ডেস্ক/অ্যাসেট বরাদ্দ, ক্রস-ডেস্ক লক, বারকোড ট্র্যাকিং, PC পার্টস, ওয়ারেন্টি ও RMA। |
| **Procurement (`/api/procurement`)** | `GET /vendors`, `GET/POST /`, `GET/PUT/DELETE /:id`, `PATCH /:id/status` | পারচেজ অর্ডার (PO) লাইফসাইকেল। |

#### ছ. রিসেলার, চ্যানেল পার্টনার বিলিং ও পার্টনার পোর্টাল
| গ্রুপ | প্রধান এন্ডপয়েন্ট | বিবরণ |
|---|---|---|
| **Resellers (`/api/resellers`)** | `POST /partner-sheets/webhook` (পাবলিক টোকেনড, 10/min), `GET/POST /resellers`, `GET/PUT /resellers/:id`, `GET /reseller-status-noc`, `GET/POST/PATCH/DELETE /bandwidth-requests`, `PATCH /bandwidth-requests/:id/review`, `POST /bandwidth-requests/:id/apply`, `GET /bandwidth-report`, `GET/POST /billing-logs`, `GET /financial-audit-logs`, `POST /resellers/:id/discounts`, `GET/POST/PATCH/DELETE /resellers/:id/billing-rules`, `GET /monthly-summary`, `POST /generate-bills`, `POST /invoice/:resellerId/finalize`, `GET /invoice/:resellerId`, `POST /invoice/:resellerId/send-email`, `POST /resellers/:id/retroactive-bandwidth/preview|apply`, `POST /resellers/:id/rate-change`, `GET /partner-report` | রিসেলার ম্যানেজমেন্ট, বিলিং রুলস, ইনভয়েস ও রিপোর্ট। |
| **Channel Partners (`/api/channel-partners`)** | `GET/POST/PUT /products`, `POST /products/import`, `GET/POST/PUT/DELETE /:resellerId/users`, `POST /:resellerId/import-user-list`, `POST /:resellerId/import-partner-advances`, `POST /:resellerId/maxim-sync`, `GET /:resellerId/user-payments`, `POST /:resellerId/user-payments/init|record|bulk`, `GET /:resellerId/commission-summary`, `POST /:resellerId/commission-generate`, `POST /:resellerId/commission/finalize-month`, `PATCH /:resellerId/commission/:logId/adjust|finalize|unfinalize`, `POST /:resellerId/commission-payments`, `POST /:resellerId/advances`, `/bulk`, `PATCH /:resellerId/advances/:advanceId/apply|dispute|reverse`, `POST /:resellerId/reconciliation/initiate`, `POST /:resellerId/reconciliation/:reconciliationId/approve|reject`, `GET /:resellerId/statement` | চ্যানেল পার্টনার কমিশন, অ্যাডভান্স, Maxim সিঙ্ক ও মাসিক রিকনসিলিয়েশন লকিং। |
| **Partner Portal (`/api/partner`)** | `POST /login`, `POST /logout`, `GET /me`, `GET /dashboard`, `GET /billing/current-bill|previous-due|paid-this-month`, `GET /commission-summary|commission-history|commission-payments`, `GET/POST /requests`, `PUT /requests/:id`, `GET /payments`, `GET /invoice/:billId`, `POST /settings/password`, `POST /settings/profile-image`, `GET /avatar/:file` | রিসেলার/পার্টনার সেলফ-সার্ভিস পোর্টাল API। |
| **Partner Onboarding (`/api/partner-onboardings`)** | `GET/POST /`, `GET/PUT/DELETE /:id`, `PATCH /:id/status`, `POST /:id/convert` | নতুন পার্টনার অনবোর্ডিং ফর্ম ও রিসেলারে রূপান্তর। |

> **ডেভেলপার নোট:** `server/routes/channelPartnerBillingRoutes.js` ফাইলটি `routes/index.js`-এ আলাদাভাবে মাউন্ট করা নেই; সমস্ত সক্রিয় ও লেগ্যাসি চ্যানেল পার্টনার বিলিং/রিকনসিলিয়েশন রুট `channelPartnerRoutes.js` (`/api/channel-partners/*`)-এ মাউন্ট করা।

#### জ. নোটিশ, কল রেকর্ডিং, Content Studio, অফিস অপারেশন ও অডিট
- **Dashboard & Profile:**
  - `GET /api/dashboard/user`, `GET /api/dashboard/admin`, `GET /api/sidebar`
  - `GET /api/profile`, `GET /api/profile/:id`, `GET /api/profile/presence`, `GET /api/profile/:id/presence`, `POST /api/profile/sessions/:sessionId/revoke`
  - `GET /api/approvals/:id` (Auth; পাবলিক ভিউ `/api/approvals/public/:id`)
- **Notices (`/api/notices`):** `GET /`, `POST /:id/acknowledge`, `GET /manage/options`, `GET /manage`, `POST /`, `PUT /:id`, `PATCH /:id/status`, `PATCH /:id/pin`, `DELETE /:id`
- **Call Recordings (`/api/call-recordings`):**
  - ডাইরেক্ট আপলোড ও প্লেব্যাক: `GET /`, `POST /` (≤256 MiB অডিও), `POST /zip` (≤1 GiB ZIP, 10,000 এন্ট্রি, 2 GiB এক্সপ্যান্ডেড, 256 MiB/ফাইল), `PATCH /:id`, `GET /:id/audio` (Range স্ট্রিমিং)
  - রিজিউমেবল বাল্ক ইমপোর্ট (`npm run recordings:imports`): `GET /imports`, `GET /imports/:id`, `POST /imports/:id`, `PUT /imports/:id/parts/:part` (16 MiB চাংক), `POST /imports/:id/complete`, `DELETE /imports/:id` — সীমা: **10 GiB ZIP**, 10,000 এন্ট্রি, **32 GiB এক্সপ্যান্ডেড**, **2 GiB/অডিও ফাইল**, 7 দিনের মেয়াদ।
- **Content Studio (`/api/content-studio`, `CONTENT_STUDIO_MEDIA_ENABLED=true` ও `canManageContentStudio`):**
  - `POST /media/:postId` (≤256 MiB ইমেজ/ভিডিও, লকড মাসে `423`), `GET/HEAD /media/:postId/:assetId` (Range স্ট্রিমিং)
  - মাল্টিপার্ট আপলোড: `POST /multipart/:id`, `PUT /multipart/:id/parts/:part`, `POST /multipart/:id/complete`, `DELETE /multipart/:id`
  - এমবেডেড UI ও প্রক্সি: `GET /ui`, `GET /ui/*`, `/studio/*`
- **Office Work & Field Operations:**
  - `/api/office-work`: `GET /`, `POST /`, `PUT /:id`, `PUT /:id/toggle`, `DELETE /:id`, `POST /:id/sessions`, `GET /performance/summary`, `GET/POST /performance/kpi-targets`
  - `/api/route-visits`: `GET/POST /routes`, `GET/POST /`, `PUT /:id`, `PATCH /:id/verify`, `GET /reports/daily`, `GET /reports/monthly`, `GET/POST /targets`
  - `/api/internet-registrations`: `GET /`, `POST /`, `GET /branches`, `GET /packages`, `GET /free-ids`, `POST /free-ids`, `POST /free-ids/bulk`
  - `/api/phone-directory`: `GET /`, `POST /`, `PUT /:id`, `DELETE /:id`, `GET /export`, `GET /users`
- **RBAC, Menus & Audit:** `/api/roles` (`GET /`, `POST /save`, `DELETE /:id`, `POST /assign`, `POST /assign-bulk`), `/api/permissions` (`GET /manage` — `requireFreshAuth`, `POST /update`, `POST /clear`; সবগুলোতে `permissions.manage` আবশ্যক), `/api/admin/menus` (`GET /`, `GET /catalog`, `POST /`, `POST /order`, `PATCH /visibility`, `DELETE /:id`), `/api/audit-logs`, `/api/audit/*` (reconciliation verify, log completeness, integrity check, financial health), `/api/system-logs/*` (errors, analytics, export, active-sessions revoke, client-error)
- **WhatsApp Internal & Standalone Worker:**
  - Office API: `/api/internal/whatsapp` (`GET /status`, `GET /qr`, `POST /start|reconnect|stop|test|test-image`) এবং `/api/internal/whatsapp-worker` (`GET/POST /jobs/next`, `POST /jobs/:id/complete|fail`, `POST /state`) — `WHATSAPP_WORKER_API_KEY` সুরক্ষিত।
  - Standalone Worker (`whatsapp-worker/server.js`, পোর্ট `:4010`): `GET /health`, `GET /api/whatsapp/status`, `/sessions`, `/qr`, `POST /api/whatsapp/start|reconnect|stop|send-approval|send-test|send-test-image` (সাথে `worker-watchdog.sh` ও `start-worker.sh`)।
- **HR Document Generators (১৫টি মডিউল):**
  - অভিন্ন REST প্যাটার্ন (`POST /`, `GET /next-numbers`, `GET /`, `GET /:id`, `PUT /:id`, `DELETE /:id`): `/api/appointment-letters`, `/api/noc-letters`, `/api/no-dues-certificates`, `/api/experience-certificates`, `/api/salary-increments`, `/api/promotions`, `/api/pips`, `/api/punishments`, `/api/department-changes`, `/api/termination-letters`, `/api/device-handovers`, `/api/employee-suggestions`, `/api/meeting-minutes`, `/api/employee-of-the-year`
  - ব্যতিক্রম — `/api/employee-of-the-month`: `GET /latest`, `GET /`, `PUT /:awardMonth`, `PATCH /:awardMonth/publish`, `DELETE /:awardMonth`

---

## ৫. ইউজার ম্যানুয়াল (User Manual / End-User Guide)

### ৫.১ গেটিং স্টার্টেড (Getting Started)
1. **লগইন:**
   - **অফিস ব্যবহারকারী:** `https://office.speednetkhulna.com/login` পেজে যান। আপনার ফোন নম্বর, ইমেইল অথবা Employee ID (`SN-...`) এবং পাসওয়ার্ড দিয়ে লগইন করুন।
   - **চ্যানেল পার্টনার/রিসেলার:** `https://partner.speednetkhulna.com/login` পেজে যান। প্রদত্ত ইউজারনেম ও পাসওয়ার্ড দিন।
2. **প্রথমবার লগইনে পাসওয়ার্ড পরিবর্তন:**
   - যদি আপনার অ্যাকাউন্টে টেম্পোরারি পাসওয়ার্ড (`must_change_password`) সেট করা থাকে, তবে নতুন পাসওয়ার্ড সেট না করা পর্যন্ত ডেটা এডিট/সাবমিট করা যাবে না। **Profile / Settings** পেজে গিয়ে নিরাপদ পাসওয়ার্ড দিন।
3. **ড্যাশবোর্ড পরিচিতি:**
   - বাম পাশের সাইডবারে আপনার রোল ও পারমিশন অনুযায়ী মেনুগুলো প্রদর্শিত হবে।
   - নতুন গুরুত্বপূর্ণ নোটিশ থাকলে ড্যাশবোর্ডে তা দেখাবে; পড়ে **Acknowledge** করুন।

### ৫.২ ফিচার-ভিত্তিক ধাপে ধাপে গাইড

#### ১) কর্মীদের দৈনন্দিন হাজিরা ও ছুটি (Employee Self-Service)
- **হাজিরা দেখা (`My Attendance`):** আপনার দৈনিক ইন-পাঞ্চ, আউট-পাঞ্চ, লেট স্ট্যাটাস এবং মাসিক সামারি দেখুন।
- **লেট রিজন বা মিসিং আউট-পাঞ্চ আবেদন:** দেরিতে প্রবেশ করলে নির্দিষ্ট এন্ট্রির পাশে **Submit Reason** দিন। আউট-পাঞ্চ মিস হলে **Request Missing Out-Punch** সাবমিট করে অনুমোদনের জন্য পাঠান।
- **ছুটির আবেদন (`Apply Leave` / `My Leaves`):** ছুটির ধরন, শুরু ও শেষ তারিখ এবং কারণ লিখে সাবমিট করুন। **Pending** অবস্থায় থাকাকালে আবেদন এডিট বা বাতিল করতে পারবেন। অনুমোদনের পর **Approval Letter** প্রিন্ট করতে পারবেন।

#### ২) HR ও অ্যাডমিনিস্ট্রেটর গাইড
- **বায়োমেট্রিক ডিভাইস ও ডোর লগ:** **Attendance Hub → Door Access Logs** থেকে পাঞ্চ লগ দেখুন। অনুমোদিত অ্যাডমিনরা নতুন ZKTeco ডিভাইস অ্যাপ্রুভ এবং প্রয়োজনে **Remote Door Unlock** করতে পারবেন।
- **পে-রোল (`Payroll`):** **Calculate** দিয়ে মাসিক বেতন হিসাব করুন, প্রিভিউ যাচাই করুন এবং **Finalize** করে প্রতিটি কর্মীর **Payslip** তৈরি করুন।
- **HR লেটার জেনারেটর (`HR Documents`):** নির্দিষ্ট লেটার নির্বাচন করে কর্মীর তথ্য পূরণ করুন এবং প্রিন্ট-রেডি অফিসিয়াল ডকুমেন্ট তৈরি করুন।
- **নোটিশ প্রকাশ (`Notice Management`):** ড্রাফট তৈরি করুন, টার্গেট অডিয়েন্স (`Everyone`, নির্দিষ্ট রোল, ডিপার্টমেন্ট, বা ইউজার) নির্ধারণ করুন, এবং সময়মতো Publish/Archive করুন।

#### ৩) সাপোর্ট টিকেট ও ফিল্ড অপারেশন গাইড
```mermaid
flowchart LR
    A["নতুন টিকেট তৈরি\n(Customer Search / Call)"] --> B["ডুপ্লিকেট চেক ও\nটেকনিশিয়ান অ্যাসাইন"]
    B --> C["FCM পুশ নোটিফিকেশন\n(Technician App)"]
    C --> D["ফিল্ড ওয়ার্ক রিপোর্ট\nও ফটো আপলোড"]
    D --> E["ভেরিফিকেশন কল\n(3CX / Call Log)"]
    E --> F["সমাধান / ক্লোজ\n(ভুল হলে Revert)"]
```
- টিকেটের **Live Status** থেকে কাস্টমারের MikroTik লাইভ স্ট্যাটাস চেক করুন।
- সমাধানের পর **Verification Call Queue** থেকে গ্রাহককে কল করে সন্তুষ্টি যাচাই করুন।
- **Operations Closing Dashboard** এবং **Technician Heatmap** দিয়ে দৈনিক পারফরম্যান্স ও বারবার সমস্যা হওয়া কাস্টমারদের (**Repeat Support Report**) শনাক্ত করুন।

#### ৪) IT Asset, বারকোড ও ওয়ারেন্টি গাইড
- **নতুন প্রোডাক্ট এন্ট্রি (`IT Asset`):** প্রোডাক্ট নাম, ক্যাটাগরি (`PC`, `Mobile`, `Monitor`, ইত্যাদি), ব্র্যান্ড, ভেন্ডর, পারচেজ ডেট, ওয়ারেন্টি মাস এবং PC হলে সম্পূর্ণ হার্ডওয়্যার কনফিগারেশন সংরক্ষণ করুন।
- **ডেস্ক অ্যাসাইনমেন্ট (`Asset Management → Desks`):**
  - ফ্রি `in_stock` প্রোডাক্ট ডেস্কে বরাদ্দ করুন।
  - কোনো প্রোডাক্ট একটি ডেস্কে বরাদ্দ থাকা অবস্থায় **Single-Desk Lock** চালু থাকে; অন্য ডেস্কে নেওয়ার আগে অবশ্যই **Release to Stock** করতে হবে।
- **বারকোড/QR প্রিন্ট ও স্ক্যান:**
  - **Desk Tag:** নাম, পদবি, অফিস ফোন ও ইমেইলসহ প্রিন্ট হয়।
  - **Individual Asset Tag:** শুধুমাত্র প্রোডাক্ট কোড, বারকোড ও QR থাকে (পরিষ্কার হার্ডওয়্যার লেবেলিংয়ের জন্য)।
  - **Print All Assets:** এক ক্লিকে A4 পেজে ২/৩/৪ কলামে কাট-লাইনসহ সব স্টিকার প্রিন্ট করুন।
  - **Scan:** উপরের হেডারের **Scan** বাটনে ক্লিক করে ক্যামেরা, ছবি বা USB বারকোড স্ক্যানার দিয়ে যেকোনো আইটেম ট্র্যাক করুন। যেকোনো স্মার্টফোন দিয়ে QR স্ক্যান করলে `/asset-track/<token>` অনলাইন ভেরিফিকেশন ফর্ম খুলবে।
- **ওয়ারেন্টি ও RMA (`Warranty` ট্যাব):** যেসব প্রোডাক্টে ওয়ারেন্টি আছে শুধু সেগুলোই এখানে দেখাবে। মেয়াদোত্তীর্ণ হওয়ার ৩০ দিনের মধ্যে অ্যালার্ট পাবেন এবং **Log Warranty Claim** দিয়ে RMA ট্র্যাক করে সমাধান শেষে **Mark Resolved** করতে পারবেন।

#### ৫) চ্যানেল পার্টনার বিলিং (Office & Partner Portal)
- **অফিস অ্যাডমিন:**
  1. **Resellers / Channel Partners** থেকে ইউজার লিস্ট বা Excel ইমপোর্ট করুন (অথবা **Maxim Sync** চালান)।
  2. প্রয়োজনে **Partner Advances** রেকর্ড করুন (সিঙ্গেল বা বাল্ক)।
  3. মাস শেষে **Commission Generate → Reconcile → Approve** করুন। লক হওয়ার পর কোনো আর্থিক এন্ট্রি পরিবর্তন করা যাবে না।
- **চ্যানেল পার্টনার (`partner.speednetkhulna.com`):**
  - **Dashboard:** বর্তমান বিল, পূর্বের বকেয়া, এই মাসের পেমেন্ট বা কমিশন সামারি দেখুন।
  - **Requests (Distribution Partner):** নতুন ব্যান্ডউইথ রিকোয়েস্ট দিন বা পেন্ডিং রিকোয়েস্ট এডিট করুন।
  - **Payments / Invoice:** পেমেন্ট হিস্ট্রি ও ইনভয়েস নতুন ট্যাবে ওপেন/প্রিন্ট করুন।

### ৫.৩ সাধারণ জিজ্ঞাসা ও ট্রাবলশুটিং (FAQ & Troubleshooting)
| সমস্যা | সম্ভাব্য কারণ | সমাধান |
|---|---|---|
| লগইন করতে গেলে **Too many login attempts (429)** দেখায় | একই অ্যাকাউন্টে ১৫ মিনিটে ৫ বারের বেশি ভুল পাসওয়ার্ড দেওয়া হয়েছে | ১৫ মিনিট অপেক্ষা করুন অথবা অ্যাডমিনকে **Unlock Login** করতে বলুন। |
| কোনো পেজে **Access Denied** দেখায় | আপনার রোলে প্রয়োজনীয় পারমিশন নেই | Super Admin-এর কাছ থেকে **Manage Permissions** পেজে পারমিশন চান। |
| **Please change your temporary password first (403)** | প্রথমবার লগইন বা অ্যাডমিন কর্তৃক পাসওয়ার্ড রিসেট করা হয়েছে | **Profile / Settings** পেজে গিয়ে নতুন পাসওয়ার্ড সেট করুন। |
| অ্যাসেট অন্য ডেস্কে সরানো যাচ্ছে না | Single-Desk Lock চালু আছে | প্রথমে এডিট মোডে গিয়ে **Release to Stock** করুন, তারপর নতুন ডেস্কে অ্যাসাইন করুন। |
| ডুপ্লিকেট Desk Code সেভ হচ্ছে না (`409`) | একই `desk_code` অন্য একটি ডেস্কে ব্যবহৃত হচ্ছে | ইউনিক কোড দিন (যেমন `SN-TEC-002`) অথবা ফাঁকা রাখলে স্বয়ংক্রিয় কোড তৈরি হবে। |
| QR স্ক্যানে ফর্ম লোড হয় কিন্তু ছবি নেই | সার্ভারে সংশ্লিষ্ট কর্মীর ফাইল নেই | সিস্টেম নিরাপদভাবে নামের প্রথম অক্ষর (Initials) দেখায়; চাইলে এমপ্লয়ি প্রোফাইলে ছবি আপলোড করুন। |
| WhatsApp নোটিফিকেশন যাচ্ছে না | সেশন ডিসকানেক্ট বা ওয়ার্কার বন্ধ | **Support / WhatsApp Settings** থেকে স্ট্যাটাস দেখুন ও নতুন QR স্ক্যান করে রিকানেক্ট করুন। |

---

## ৬. টেস্টিং ও সিকিউরিটি (Testing & Security)

### ৬.১ টেস্টিং ও কোয়ালিটি অ্যাসুরেন্স (Testing Strategy)
প্রোজেক্টে **৭০টি স্বয়ংক্রিয় ব্যাকএন্ড টেস্ট স্যুট** (`server/tests/*.test.cjs`), ফ্রন্টএন্ড লিন্ট ও প্রোডাকশন বিল্ড যাচাই, এবং E2E স্মোক টেস্ট (`ops/e2e/login-persistence.smoke.cjs`) রয়েছে।

#### প্রধান টেস্ট ক্যাটাগরিসমূহ
- **Auth & Session Security:** `auth-security`, `auth-session-persistence`, `auth-change-password`, `auth-login-logging`, `login-rate-store`, `partner-auth-security`
- **RBAC & Privacy:** `permission-security`, `assets-rbac`, `attendance-door-rbac`, `leave-management-rbac`, `employee-privacy-security`, `biometric-pin-exposure`, `user-management-permissions`
- **Financial & Billing Integrity:** `billing-rules-engine`, `billing-rules`, `financial-security`, `financial-retroactive`, `financial-workflow-regression`, `reconciliation-legacy-lock`, `payroll-calculation`
- **Support, 3CX & Biometric:** `support-3cx-call-handoff`, `threecx-cdr-receiver`, `support-office-scope`, `support-ticket-duplicate`, `support-verification-module`, `biometric-push-auth`, `biometric-verify-mode`
- **Upload, Media & Worker Security:** `upload-security`, `content-studio-storage-security`, `image-decode-security`, `call-recording-imports`, `call-recordings-zip`, `worker-render-security`, `worker-resource-security`, `mail-address-security`, `env-loader-security`

#### টেস্ট ও ভ্যালিডেশন কমান্ড
```bash
# ব্যাকএন্ড সিকিউরিটি ও রিগ্রেশন টেস্ট (PostgreSQL সহ)
cd server
ATTENDANCE_TEST_DATABASE_URL="postgres://<user>:<pass>@127.0.0.1:5432/<db>" npm test

# ব্যাকএন্ড সিনট্যাক্স চেক
find server -path '*/node_modules' -prune -o -type f \( -name '*.js' -o -name '*.cjs' \) -print0 | xargs -0 -n1 node --check

# অফিস ক্লায়েন্ট লিন্ট ও বিল্ড
cd client && npm run lint && npm run build

# পার্টনার পোর্টাল বিল্ড
cd client-partner && npm run build
```

#### CI/CD পাইপলাইন (GitHub Actions)
- **`.github/workflows/deploy.yml` (`CI Validation`):** `main` ব্রাঞ্চে Push/PR-এ (১) ডিসপোজেবল **PostgreSQL 16** সার্ভিস কন্টেইনারে সার্ভার সিনট্যাক্স চেক ও ৭০টি টেস্ট রান, (২) `client/` লিন্ট, প্রোডাকশন বিল্ড এবং `Content-Security-Policy` + `VITE_RELEASE_SHA` আর্টিফ্যাক্ট ভেরিফিকেশন (৭ দিনের রিটেনশন), (৩) `client-partner/` বিল্ড ও আর্টিফ্যাক্ট ভেরিফিকেশন।
- **`.github/workflows/secrets-scan.yml`:** রিপোজিটরির ট্র্যাকড ফাইল ও ফরবিডেন পাথ (`.env`, `secrets/`, `ssh_key`, ওয়ান-অফ স্ক্রিপ্ট) এবং হার্ডকোডেড ক্রেডেনশিয়াল স্ক্যান করে।

### ৬.২ সিকিউরিটি প্রোটোকল (Security Protocols)
1. **পাসওয়ার্ড ও এনক্রিপশন:**
   - পাসওয়ার্ড `bcryptjs` দিয়ে হ্যাশ করা হয়।
   - MikroTik রাউটারের পাসওয়ার্ড (`server/services/supportRouterCrypto.js`) **AES-256-GCM** এনভেলপে (`{ v: 1, iv, tag, data }`, ১২-বাইট র‍্যান্ডম IV, base64) এনক্রিপ্ট করে রাখা হয়। এনক্রিপশন কী SHA-256 দিয়ে `ROUTER_VAULT_KEY` থেকে ডিরাইভ করা হয় (ডিক্রিপ্টে লেগ্যাসি `JWT_SECRET`/`SESSION_SECRET` ফলব্যাক সমর্থিত) এবং কখনো API রেসপন্সে পাঠানো হয় না।
2. **অথেনটিকেশন ও সেশন সুরক্ষা:**
   - JWT `HS256` অ্যালগরিদমে সীমাবদ্ধ; `session_start` সর্বোচ্চ ৩০ দিনের হার্ড লিমিট।
   - `token_version` এবং ডাটাবেজ স্ট্যাটাস (`active`) প্রতিটি রিকোয়েস্টে ক্রস-ওয়ার্কার রিভোকেশন নিশ্চিত করে।
   - কুকি `HttpOnly`, প্রোডাকশনে `Secure` ও `SameSite=Strict`।
3. **HTTP হেডার ও নেটওয়ার্ক সুরক্ষা:**
   - `helmet` (প্রোডাকশনে CSP, `X-Frame-Options: sameorigin`, COOP, CORP)।
   - `TRUST_PROXY` শুধুমাত্র `loopback` অ্যালাউ করে (IP স্পুফিং প্রতিরোধে)।
   - কঠোর CORS অ্যালাউ-লিস্ট (ওয়াইল্ডকার্ড নিষিদ্ধ, trailing root dot নরমালাইজেশনসহ) এবং ২-মাত্রিক রেট লিমিটিং।
4. **ফাইল আপলোড ও প্রাইভেট ডিরেক্টরি গেট:**
   - ফাইল আপলোডে MIME allowlist, Magic-Byte ভ্যালিডেশন, এবং র‍্যান্ডম ফাইলনেম ব্যবহার করা হয় (ক্লায়েন্টের ফাইলনেম কখনো ব্যবহৃত হয় না)।
   - `nid-` প্রিফিক্সযুক্ত NID স্ক্যান ফাইলসমূহ `0o600` পারমিশনে সেভ হয় এবং ফ্রেশ অথ + `nidAccess` ছাড়া অ্যাক্সেস নিষিদ্ধ।
   - `seals`, `partner_onboarding`, `route_visits`, `partner` সাব-ডিরেক্টরি অথেনটিকেশন-গেটেড।
   - সমস্ত `/uploads` রেসপন্সে `X-Content-Type-Options: nosniff` এবং নন-ইমেজ ফাইলে `Content-Disposition: attachment`।
5. **পাবলিক এনুমারেশন প্রতিরোধ:**
   - পাবলিক QR ট্র্যাকিং ও এমপ্লয়ি প্রোফাইল শুধুমাত্র নন-এনুমারেবল UUID `public_id` দিয়ে কাজ করে।
6. **অপরিবর্তনীয় অডিট ট্রেইল ও ব্যাকআপ/মনিটরিং নীতি:**
   - রিসেলার ফাইন্যান্সিয়াল পরিবর্তনসমূহ `reseller_financial_audit_logs` টেবিলে সংরক্ষিত হয় এবং `reconciliationLock` অনুমোদিত মাসে পরিবর্তন বন্ধ রাখে।
   - প্রোডাকশন স্কিমা চেকের আগে বর্তমান PostgreSQL ডাটাবেজ ব্যাকআপ যাচাই করা বাধ্যতামূলক।
   - সিকিউরিটি রিপোর্টিংয়ের জন্য `/.well-known/security.txt` সক্রিয় (`security@speednetkhulna.com`)।
7. **Excel/CSV পার্সার আইসোলেশন ও বম্ব প্রোটেকশন (`server/utilities/xlsxGuard.js` ও `xlsxParseWorker.js`):**
   - SheetJS `0.20.3` পিন করা এবং আনট্রাস্টেড ফাইল পার্সিং HTTP ইভেন্ট লুপের বাইরে বিচ্ছিন্ন Node `worker_threads`-এ চলে।
   - রিসোর্স সীমা: `maxOldGenerationSizeMb: 64`, `maxYoungGenerationSizeMb: 16`, `stackSizeMb: 4`, **৩,০০০ ms টাইমআউট**, এবং সর্বোচ্চ **২টি কনকারেন্ট পার্সার** (বেশি হলে `429`)।
   - ইনপুট সীমা: সর্বোচ্চ **5 MB** ফাইল, `.xlsx`/`.xls`/`.csv` অ্যালাউ-লিস্ট, **৫,০০০ রো**, **১০০ কলাম**, **১,০০,০০০ সেল**, এবং প্রতি সেলে **৩২,৭৬৭ অক্ষর**। ফর্মুলা/মেটাডেটা ও প্রোটোটাইপ পলিউশন কী (`__proto__`, `constructor`, `prototype`) স্ট্রিপ করা হয়।
8. **WhatsApp স্ক্রিনশট রেন্ডার স্যান্ডবক্স (`whatsapp-worker/renderSecurity.js`):**
   - অ্যাপ্রুভাল লেটার স্ক্রিনশট পেজে JavaScript বন্ধ থাকে (`setJavaScriptEnabled(false)`)।
   - রিকোয়েস্ট ইন্টারসেপশনে কেবল `about:blank`, নিরাপদ রাস্টার `data:` URI (≤2 MB PNG/JPEG/WebP/GIF) এবং HTTPS `fonts.googleapis.com` (`/css`, `/css2`) ও `fonts.gstatic.com` (`/s/*`) অনুমোদিত; ক্লিপ সাইজ সীমা সর্বোচ্চ **`1200 x 6000`**।

### ৬.৩ ব্যাকআপ, ডিজাস্টার রিকভারি ও মনিটরিং স্ক্রিপ্ট (`server/scripts/` ও `ops/`)
| স্ক্রিপ্ট | উদ্দেশ্য ও রিটেনশন নীতি |
|---|---|
| `office_pg_backup.sh` | দৈনিক PostgreSQL ডাম্প (`.dump`), লোকাল ও এনক্রিপ্টেড ক্লাউড (`rclone` `mega-crypt:`) — **৩০ দিন রিটেনশন** (`umask 077`)। |
| `office_wal_sync.sh` | PostgreSQL WAL আর্কাইভ এনক্রিপ্টেড ক্লাউডে সিঙ্ক (`mega-crypt:wal/`) — লোকাল **৭ দিন রিটেনশন** (লক-সুরক্ষিত)। |
| `office_files_backup.sh` | `uploads/`, WhatsApp সেশন ও `secrets/`-এর দৈনিক এনক্রিপ্টেড আর্কাইভ (`.tar.gz` → `mega-crypt:files/`) — **৩০ দিন রিটেনশন**। |
| `office_health_watchdog.sh` | API ও PM2 হেলথ ওয়াচডগ; ব্যর্থ হলে স্বয়ংক্রিয় রিস্টার্ট/আপস্ট্রিম সুইচ (`switch_api_upstream.sh`) ও ওয়েবঅহুক অ্যালার্ট। |
| `synthetic_30s_monitor.sh` | প্রতি ৩০ সেকেন্ডে লাইভ এন্ডপয়েন্ট ও আপলোড হেলথ চেক। |
| `uptime_daily_report.sh` | `Asia/Dhaka` দিন অনুযায়ী দৈনিক আপটাইম ও এরর সামারি রিপোর্ট। |
| `apply-performance-indexes.js` | পারফরম্যান্স ইনডেক্স অপ্টিমাইজেশন (`npm run db:optimize-indexes`)। |
| `migrate-mikrotik-env-to-db.js` | ENV ভিত্তিক MikroTik রাউটার তথ্য ডাটাবেজে মাইগ্রেশন। |
| `init-whatsapp-auth.js` | WhatsApp লোকাল অথেনটিকেশন ইনিশিয়ালাইজার (`npm run whatsapp:auth`)। |
| `backfill-weekend-duty-status.js` | উইকেন্ড ডিউটি স্ট্যাটাস ব্যাকফিল। |
| `ops/db_tunnel_ssh2.cjs` | SSH টানেল হেল্পার (লেগ্যাসি ডেভ পরিবেশের জন্য)। |
| `ops/e2e/login-persistence.smoke.cjs` | লগইন ও সেশন পারসিস্টেন্স E2E স্মোক টেস্ট। |

### ৬.৪ RBAC পারমিশন ম্যাট্রিক্স (`server/utilities/permissionRegistry.js`)
- **মাস্টার অ্যাডমিন:** `MASTER_ADMIN_EMPLOYEE_IDS = {"SN-01"}` সর্বদা সম্পূর্ণ অ্যাক্সেস পায়।
- **সিঙ্গেল সোর্স অব ট্রুথ:** `getEffectivePermissions()` ডাটাবেজের **`v_effective_user_permissions`** SQL ভিউ থেকে রোল গ্রান্ট এবং `user_permission_overrides` (`allow`/`deny`) সমাধান করে।
- **`role_id` নন-বাইপাস নীতি:** যেসব ইউজারের `role_id` সেট করা আছে, তারা নামের ভিত্তিতে (যেমন রোলের নাম `"Super Admin"` হলেও) স্বয়ংক্রিয় বাইপাস পায় না — তাদের অনুমতি সম্পূর্ণভাবে রোলের কনফিগারেশন ও ওভাররাইড দ্বারা নির্ধারিত।
- **লেগ্যাসি ডিনাই প্রোটেকশন:** `role_id`-বিহীন লেগ্যাসি ইউজারদের ক্ষেত্রে `user_permission_overrides`-এ `effect = 'deny'` থাকলে সেটি হার্ডকোডেড ডিফল্টও মুছে দেয় (এবং ক্যানোনিকাল ও লেগ্যাসি উভয় আলিয়াস সক্রিয়ভাবে বাদ দেয়)।

#### সম্পূর্ণ পারমিশন ম্যাপিং (৬০টি মেনু/ফিচার কী + `all_access`)
| ডোমেইন | লেগ্যাসি কী → ক্যানোনিকাল কী |
|---|---|
| **সিস্টেম ও অ্যাডমিন** | `all_access` → `system.all_access` · `p_manage_users` → `users.manage` · `p_edit_any_profile` → `users.edit.any` · `p_manage_permissions` → `permissions.manage` · `p_manage_menus` → `menus.manage` · `p_system_logs` → `audit.system_logs.view` · `p_reports` → `reports.view` · `p_notices` → `notices.manage` · `p_phone_directory` → `phone_directory.view` |
| **এমপ্লয়ি ও HR ডকুমেন্ট** | `p_employees` → `employees.view` · `p_employee_create_edit` → `employees.create_edit` · `p_appointment_letter` → `appointment_letters.generate` · `p_termination_letter` → `termination_letters.generate` |
| **হাজিরা, রোস্টার ও ডোর** | `p_attendance_view` → `attendance.view` · `p_attendance_manage` → `attendance.manage` · `p_roster_manage` → `attendance.roster.manage` · `p_door_logs_view` → `attendance.door_logs.view` · `p_door_devices_manage` → `attendance.door_devices.manage` |
| **ছুটি ও পে-রোল** | `p_manage_leaves` → `leave.manage` · `p_leave_submission` → `leave.submit` · `p_apply_leave` → `leave.apply` · `p_my_leaves` → `leave.my` · `p_approvals` → `leave.approvals.view` · `p_entitlements` → `leave.entitlements.manage` · `p_calendar` → `calendar.view` · `p_payroll_manage` → `payroll.manage` · `p_payroll_view` → `payroll.view` |
| **সাপোর্ট ও নেটওয়ার্ক** | `p_support_view` → `support.ticket.view` · `p_support_create` → `support.ticket.create` · `p_support_update` → `support.ticket.update` · `p_support_assign` → `support.ticket.assign` · `p_support_revert` → `support.ticket.revert` · `p_support_mikrotik_sync` → `support.mikrotik.sync` · `p_support_router_manage` → `support.router.manage` |
| **রিসেলার ও বিলিং** | `p_reseller_list` → `reseller.list` · `p_reseller_profile` → `reseller.profile` · `p_add_reseller` → `reseller.add` · `p_request_bw` → `reseller.requests.create` · `p_requests_admin` → `reseller.requests.review` · `p_approve_request` → `reseller.requests.approve` · `p_tech_task` → `reseller.tasks.manage` · `p_bandwidth_report` → `reseller.bandwidth_report.view` · `p_noc_view` → `reseller.status_noc.view` · `p_billing_logs` → `billing.logs.view` · `p_add_discount` → `billing.discount.add` · `p_monthly_summary` → `billing.monthly_summary.view` · `p_generate_bill` → `billing.generate_bill` · `p_invoice` → `billing.invoice.view` · `p_view_static_invoice` → `billing.invoice.static_view` |
| **IT Asset ও প্রকিউরমেন্ট** | `p_assets_view` → `assets.view` · `p_assets_manage` → `assets.manage` · `p_asset_management` → `asset_management.manage` · `p_view_procurement` → `procurement.view` · `p_manage_procurement` → `procurement.manage` |
| **অফিস অপারেশন ও মিডিয়া** | `p_office_work` → `office_work.manage` · `p_office_work_tracker` → `work_tracker.use` · `p_work_tracker_admin` → `work_tracker.admin` · `p_route_visit` → `route_visit.manage` · `p_route_visit_verify` → `route_visit.verify` · `p_content_studio_manage` → `content_studio.manage` · `p_call_recordings_manage` → `call_recordings.manage` |

---

## ৭. রিলিজ নোটস ও চেঞ্জলগ (Release Notes & Changelog)

সম্পূর্ণ লাইন-বাই-লাইন ইতিহাস সংরক্ষিত আছে [`docs/CHANGES.md`](CHANGES.md) ফাইলে। নিচে প্রধান মাইলস্টোনগুলোর তারিখভিত্তিক সারসংক্ষেপ দেওয়া হলো:

| তারিখ (Asia/Dhaka) | প্রধান পরিবর্তন / ফিচার |
|---|---|
| **2026-12-25** | **Deep Audit (`v1.2.0`):** সম্পূর্ণ ৬১টি RBAC পারমিশন ম্যাট্রিক্স (`permissionRegistry.js`), S3/Object Storage এনভায়রনমেন্ট ভেরিয়েবল, SSL Wireless SMS ও ডুয়াল Expo/FCM পুশ স্পেসিফিকেশন, Alert Webhook ডিডুপ্লিকেশন, দ্বিভাষিক EN/BN i18n, Dark থিম ও বাংলা PDF ফন্ট, Partner Portal পেজ/রোল গেটিং, সাব-মডিউল কাঠামো, নির্দিষ্ট `/api/permissions/*` রুট, MikroTik AES-256-GCM এনক্রিপশন, XLSX Worker আইসোলেশন (`xlsxGuard.js`), এবং WhatsApp স্ক্রিনশট রেন্ডার স্যান্ডবক্স (`renderSecurity.js`) যুক্ত করা হয়েছে। |
| **2026-12-25** | **Documentation Audit (`v1.1.0`):** সম্পূর্ণ কোডবেস অডিট করে Content Studio API, Call Recordings রিজিউমেবল বাল্ক ইমপোর্ট সীমা, ১৫টি HR ডকুমেন্ট জেনারেটরের এন্ডপয়েন্ট, ১২টি মিডলওয়্যার, WhatsApp Worker (`:4010`), ব্লু/গ্রিন PM2, প্রোডাকশন ব্যাকআপ ও মনিটরিং স্ক্রিপ্ট (`mega-crypt:`), এবং CI/CD আর্টিফ্যাক্ট ভেরিফিকেশন যুক্ত করা হয়েছে। |
| **2026-12-17** | **Warranty Tracker & RMA:** `Warranty` ট্যাব শুধু ওয়ারেন্টিযুক্ত প্রোডাক্ট ফিল্টার করতে আপডেট; ডেস্কে IT Asset অ্যাসাইন করলে ওয়ারেন্টি স্বয়ংক্রিয়ভাবে কপি হয়; RMA ক্লেইম লগ ও রেজোলিউশন ফ্লো যুক্ত। |
| **2026-12-17** | **Asset Verification Form & Print All Assets:** `/asset-track/:token` লেআউট পুনর্বিন্যাস; ১-পেজ A4 কাট-লাইনসহ `Print All Assets` বারকোড/QR শিট (2/3/4 কলাম ডেনসিটি); কর্মীর নাম/ফোন/ইমেইল শুধু Desk Tag-এ সীমাবদ্ধ করা হয়েছে। |
| **2026-12-16** | **Executive Asset Dashboard:** ড্যাশবোর্ডে KPI কার্ড, অ্যালোকেশন ডোনাট চার্ট, ক্যাটাগরি/অফিস ম্যাট্রিক্স, ওয়ারেন্টি রাডার এবং এক-লাইনের হেডার Track + Scan টুলবার। |
| **2026-12-13** | **Editable Desk Code & Call Recordings Bulk Import:** অ্যাড/এডিট ডেস্কে কাস্টম `desk_code` (`409` ডুপ্লিকেট প্রোটেকশন); বড় ZIP কল রেকর্ডিং রিজিউমেবল ইমপোর্ট গাইড। |
| **2026-12-10** | **Online Barcode/QR Tracking & Strict Single-Desk Locking:** UUID `public_id` ভিত্তিক পাবলিক QR স্ক্যান পেজ (`/asset-track/:token`), লাইভ ক্যামেরা/ফটো/USB স্ক্যানার (`ScanBarcodeModal`), ক্রস-ডেস্ক লক, মিনিমালিস্ট প্রিন্ট ফর্ম (বাংলা নির্দেশনাসহ), ইউনিফর্ম টেবিল রো, এক্সপ্যান্ডেবল PC Specs এবং ওভারঅল ডিটেইলস পপআপ। |
| **2026-12-09** | **IT Asset Module:** নতুন IT Product/Asset মডিউল (`Work & Assets` সেকশনে), ক্যাটাগরি/ব্র্যান্ড ম্যানেজমেন্ট, অটো-জেনারেটেড অ্যাসেট কোড এবং ভেন্ডর লাইভ সাজেশন ও ডুপ্লিকেট প্রতিরোধ। |

---

## ৮. সম্পর্কিত টেকনিক্যাল ডকুমেন্টস

- [`docs/README.md`](README.md) — ডকুমেন্টেশন ইনডেক্স
- [`docs/SETUP_ENV.md`](SETUP_ENV.md) — লোকাল বনাম প্রোডাকশন এনভায়রনমেন্ট সেটআপ
- [`docs/3cx-cdr-integration.md`](3cx-cdr-integration.md) — 3CX PBX CDR TCP ইন্টিগ্রেশন গাইড
- [`docs/CALL_RECORDING_IMPORTS.md`](CALL_RECORDING_IMPORTS.md) — বাল্ক কল রেকর্ডিং ZIP ইমপোর্ট গাইড
- [`docs/NOTICE_MANAGEMENT.md`](NOTICE_MANAGEMENT.md) — নোটিশ ম্যানেজমেন্ট স্কিমা ও API
- [`docs/RECURRING_BILLING_RULES_PLAN.md`](RECURRING_BILLING_RULES_PLAN.md) — রিকারিং বিলিং রুলস ডিজাইন প্ল্যান
- [`docs/CHANGES.md`](CHANGES.md) — বিস্তারিত পরিবর্তন লগ (Changelog)
- [`AGENTS.md`](../AGENTS.md) — বাধ্যতামূলক ইঞ্জিনিয়ারিং ও টাইমজোন নীতিমালা
