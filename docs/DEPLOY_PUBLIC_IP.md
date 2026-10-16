# النشر على خادم بعنوان IP عام فقط | Deploying on a server with only a public IP

## ما الذي تحتاجه / What you need

| | الحد الأدنى / Minimum | مُوصى به / Recommended |
|---|---|---|
| نظام التشغيل / OS | Ubuntu 22.04/24.04 or Debian 12 (64-bit) | Ubuntu 24.04 LTS |
| المعالج والذاكرة / CPU & RAM | 2 vCPU · 4 GB | 4 vCPU · 8 GB |
| القرص / Disk | 40 GB SSD | 80 GB SSD + نسخ احتياطي خارجي |
| الشبكة / Network | Public IPv4, inbound TCP on the two ports you choose | |
| الدخول / Access | SSH as root or a sudo user | |

## الخطوات / Steps

```bash
# 1) على الخادم / on the server
sudo apt update && sudo apt install -y git openssl curl
git clone https://github.com/mscit-admin/jam3iyati.git   # private repo: use a GitHub token or deploy key
cd jam3iyati
git checkout claude/magical-lamport-gfamz8      # or main after merge

# 2) التثبيت التفاعلي / interactive install
sudo ./deploy/install.sh
```

يسألك المثبّت عن / The installer asks for:

| # | السؤال / Prompt | الافتراضي / Default | ملاحظات / Notes |
|---|---|---|---|
| 1 | عنوان IP العام / Public IP (or domain) | auto-detected | The address users type in the browser |
| 2 | منفذ HTTP / HTTP port | 80 | Redirects to HTTPS and serves the CA certificate download |
| 3 | منفذ HTTPS / HTTPS port | 443 | Use e.g. 8443 if 443 is taken; the URL then becomes `https://IP:8443` |
| 4 | نوع الشهادة / Certificate mode | 1 | **1** = generate a private CA + certificate for the IP · **2** = use your own cert + key · **3** = domain + Let's Encrypt (domains only) |
| 5 | اسم الجهة / Organisation name | Jam3iyati | Shown in the certificate |
| 6 | اسم قاعدة البيانات / DB name | jam3iyati | |
| 7 | مستخدم قاعدة البيانات / DB username | jam3iyati | |
| 8 | كلمة مرور قاعدة البيانات / DB password | random (Enter) | ≥12 chars, `A-Z a-z 0-9 . _ ~ -` |
| 9 | إتاحة منفذ قاعدة البيانات / Expose DB port? | n | If **y**: bound to `127.0.0.1` only (use an SSH tunnel), never to the internet |
| 10 | منفذ قاعدة البيانات / DB port | 5432 | Only when exposing |
| 11–13 | اسم وهاتف وكلمة مرور مدير المنصة / Super admin name, phone, password | — | Password ≥12, letters + digits; it is deleted from disk after the account is created |
| 14 | كلمة مرور تشفير النسخ / Backup passphrase | random (Enter) | **Store it off-server** — without it backups cannot be restored |
| 15 | مدة الاحتفاظ / Retention days | 30 | |
| 16 | LiveKit URL (البث المرئي) | empty | Leave empty: draws work without video |

Every answer can be pre-filled with an environment variable of the same name for unattended installs, e.g.
`sudo PUBLIC_HOST=203.0.113.10 HTTPS_PORT=443 CERT_MODE=1 ./deploy/install.sh`.

The installer then: writes `deploy/.env` (mode 600), creates the certificate in `deploy/certs/`, opens the ports in `ufw` if it is active, builds and starts the containers, waits for the backend to be healthy, creates the super administrator, and prints the URL.

## عن شهادة HTTPS على عنوان IP / About HTTPS on a bare IP

* Public certificate authorities issue certificates for **domain names**; a bare IP normally cannot get a browser-trusted Let's Encrypt certificate.
* Mode **1** therefore creates a **private certificate authority** and a server certificate whose Subject Alternative Name is your IP (valid 825 days). Each device must trust the CA **once**:
  * Download: `http://YOUR_IP/jam3iyati-ca.crt` (compare the SHA-256 fingerprint printed by the installer).
  * **iPhone**: open the link in Safari → Settings → *Profile Downloaded* → Install → Settings → General → About → **Certificate Trust Settings** → enable full trust.
  * **Android**: Settings → Security → Encryption & credentials → Install a certificate → **CA certificate**.
  * **Windows**: double-click → Install → Local Machine → *Trusted Root Certification Authorities*. **macOS**: Keychain Access → System → import → *Always Trust*.
* Without trusting the CA, browsers show a warning, and **the PWA (home-screen install, offline cache, push) will not work**, because service workers require a trusted certificate.
* Mode **2**: if your organisation (or a commercial CA that issues IP certificates) gave you a certificate for this IP, choose 2 and enter the paths to the full-chain certificate and the key.
* **Best option long term**: buy a cheap domain, point an `A` record to the IP, re-run `install.sh` and choose mode **3** — fully trusted certificates, renewed automatically, nothing to install on phones.
* Keep `deploy/certs/ca.key` secret and backed up off-server: anyone holding it can create certificates your users' phones will trust.

## المنافذ / Ports summary

| Port | Exposed to | Purpose |
|---|---|---|
| HTTP_PORT (80) | Internet | redirect to HTTPS, CA download |
| HTTPS_PORT (443) | Internet | the application and API (incl. WebSockets) |
| 4000, 3000 | internal Docker network only | backend, frontend |
| 5432 (or DB_PORT) | internal only; optionally `127.0.0.1` | PostgreSQL — **never open it in the cloud firewall** |
| 22 | your admin IPs only | SSH |

## بعد التثبيت / After installation

```bash
cd jam3iyati/deploy
docker compose ps                    # status
docker compose logs -f backend       # logs
docker compose restart               # restart
git pull && docker compose up -d --build   # update to a new version
docker compose run --rm backend node dist/db/seed.js --super-admin   # (re)create admin; set SUPERADMIN_* in .env first
# DB access when exposed on 127.0.0.1, from your PC:
ssh -L 5432:127.0.0.1:DB_PORT user@YOUR_IP   # then connect a DB client to localhost:5432
```

Backups run daily into the `backups` volume (encrypted). Copy them off the server regularly; restore steps are in [OPERATIONS.md](OPERATIONS.md).

## ما تم اختباره / What was tested

In the development environment: the installer was run end to end with pre-filled answers, using a stand-in for Docker (prompts, validation, certificate generation, `.env` permissions, database-port override, removal of the admin password). Caddy was run with the generated certificate in front of the real backend and frontend: HTTPS was trusted with the CA and rejected without it, HTTP redirected to HTTPS, the CA downloaded, login set a `Secure` cookie, and the Socket.IO WebSocket connected over HTTPS. **Not tested here:** a full `docker compose up --build` on a real server (the sandbox blocks the Debian package mirror needed by the backend image), and installing the CA on physical phones.
