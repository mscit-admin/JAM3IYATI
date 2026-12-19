#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
# Jam3iyati | جمعيتي — interactive server installer
#
# Asks for: public IP (or domain), HTTP/HTTPS ports, database name/user/password,
# first super-administrator account, backup passphrase and HTTPS certificate mode.
# Then writes deploy/.env (mode 600), prepares the certificate, builds and starts
# the stack, and creates the super administrator.
#
# Usage (on the server, from the repository):   sudo ./deploy/install.sh
# Any prompt can be pre-answered with an environment variable of the same name
# (e.g. PUBLIC_HOST=203.0.113.10 HTTPS_PORT=443 sudo -E ./deploy/install.sh).
# ─────────────────────────────────────────────────────────────────────────────
set -euo pipefail

DEPLOY_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENV_FILE="$DEPLOY_DIR/.env"
CERT_DIR="$DEPLOY_DIR/certs"
cd "$DEPLOY_DIR"

bold() { printf '\033[1m%s\033[0m\n' "$*"; }
info() { printf '\033[36m• %s\033[0m\n' "$*"; }
warn() { printf '\033[33m! %s\033[0m\n' "$*"; }
die()  { printf '\033[31m✗ %s\033[0m\n' "$*" >&2; exit 1; }
rand_hex() { openssl rand -hex "${1:-32}"; }

# ask VAR "Question" "default" [secret] [validator-regex] [error message]
ask() {
  local var="$1" q="$2" def="${3:-}" secret="${4:-}" re="${5:-}" err="${6:-قيمة غير صالحة / invalid value}" val
  if [ -n "${!var:-}" ]; then val="${!var}"
  else
    while true; do
      if [ "$secret" = "secret" ]; then
        read -rsp "$q${def:+ [Enter = auto-generate]}: " val || die "no input (run the installer in an interactive terminal)"; echo
        [ -z "$val" ] && val="$def"
        if [ -n "$val" ] && [ "$val" != "$def" ]; then
          local again; read -rsp "  أعد الإدخال للتأكيد / confirm: " again; echo
          [ "$val" = "$again" ] || { warn "غير متطابق / does not match"; continue; }
        fi
      else
        read -rp "$q${def:+ [$def]}: " val || die "no input (run the installer in an interactive terminal)"
        [ -z "$val" ] && val="$def"
      fi
      if [ -n "$re" ] && ! [[ "$val" =~ $re ]]; then warn "$err"; continue; fi
      [ -n "$val" ] && break
      warn "مطلوب / required"
    done
  fi
  if [ -n "$re" ] && ! [[ "$val" =~ $re ]]; then die "$var: $err"; fi
  [[ "$val" == *"'"* ]] && die "$var: the character ' (apostrophe) is not allowed"
  printf -v "$var" '%s' "$val"
}

# Reads KEY=VALUE lines without executing them (values may contain spaces, $, # …).
load_env() {
  local line key val
  while IFS= read -r line || [ -n "$line" ]; do
    [[ "$line" =~ ^[[:space:]]*(#|$) ]] && continue
    [[ "$line" =~ ^([A-Za-z_][A-Za-z0-9_]*)=(.*)$ ]] || continue
    key="${BASH_REMATCH[1]}"; val="${BASH_REMATCH[2]}"
    if [[ "$val" =~ ^\'(.*)\'$ ]] || [[ "$val" =~ ^\"(.*)\"$ ]]; then val="${BASH_REMATCH[1]}"; fi
    printf -v "$key" '%s' "$val"; export "$key"
  done < "$1"
}

port_free() { ! (ss -ltnH 2>/dev/null | awk '{print $4}' | grep -Eq "[:.]$1\$"); }

bold "═══ جمعيتي | Jam3iyati — server installer ═══"

# ── 0. prerequisites ─────────────────────────────────────────────────────────
[ "$(id -u)" -eq 0 ] || warn "Not running as root: Docker/firewall steps may need sudo."
command -v openssl >/dev/null || die "openssl is required (apt install openssl)"
if ! command -v docker >/dev/null; then
  ask INSTALL_DOCKER "Docker غير مثبت. تثبيته الآن عبر get.docker.com؟ / Install Docker now? (y/n)" "y" "" '^[yYnN]$'
  [[ "$INSTALL_DOCKER" =~ ^[yY]$ ]] || die "Install Docker Engine + Compose plugin, then re-run."
  curl -fsSL https://get.docker.com | sh
fi
docker compose version >/dev/null 2>&1 || die "Docker Compose plugin missing (apt install docker-compose-plugin)"

if [ -f "$ENV_FILE" ]; then
  ask REUSE_ENV "يوجد ملف إعدادات سابق. إعادة استخدامه؟ / Existing deploy/.env found. Reuse it? (y/n)" "y" "" '^[yYnN]$'
  if [[ "$REUSE_ENV" =~ ^[yY]$ ]]; then
    load_env "$ENV_FILE"
    info "Reusing $ENV_FILE"
  else
    cp "$ENV_FILE" "$ENV_FILE.bak.$(date +%s)"; info "Old file backed up."
  fi
fi

# ── 1. address & ports ───────────────────────────────────────────────────────
bold "1) العنوان والمنافذ / Address & ports"
DETECTED_IP="$(curl -fsS --max-time 5 https://api.ipify.org 2>/dev/null || hostname -I 2>/dev/null | awk '{print $1}' || true)"
ask PUBLIC_HOST "عنوان IP العام للخادم (أو اسم النطاق) / Server public IP (or domain)" "$DETECTED_IP" "" \
  '^([0-9]{1,3}(\.[0-9]{1,3}){3}|[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?)+)$' "IPv4 or domain name"
IS_IP=false; [[ "$PUBLIC_HOST" =~ ^[0-9.]+$ ]] && IS_IP=true

ask HTTP_PORT  "منفذ HTTP (إعادة توجيه + تنزيل الشهادة) / HTTP port"  "80"  "" '^[0-9]{2,5}$' "port 1-65535"
ask HTTPS_PORT "منفذ HTTPS للتطبيق / HTTPS port"                     "443" "" '^[0-9]{2,5}$' "port 1-65535"
[ "$HTTP_PORT" != "$HTTPS_PORT" ] || die "HTTP and HTTPS ports must differ"
for p in "$HTTP_PORT" "$HTTPS_PORT"; do
  (( p >= 1 && p <= 65535 )) || die "invalid port $p"
  port_free "$p" || warn "Port $p is already in use on this server (stop that service or choose another)."
done
if [ "$HTTPS_PORT" = "443" ]; then PUBLIC_ORIGIN="https://$PUBLIC_HOST"; else PUBLIC_ORIGIN="https://$PUBLIC_HOST:$HTTPS_PORT"; fi
if [ "$HTTP_PORT" = "80" ]; then HTTP_ORIGIN="http://$PUBLIC_HOST"; else HTTP_ORIGIN="http://$PUBLIC_HOST:$HTTP_PORT"; fi

# ── 2. HTTPS certificate ─────────────────────────────────────────────────────
bold "2) شهادة HTTPS / HTTPS certificate"
echo "  1) توليد شهادة للـ IP موقّعة من جهة إصدار خاصة (CA) — تُثبّت مرة واحدة على الهواتف"
echo "     Generate a private CA + server certificate for this IP (install the CA once on each phone)"
echo "  2) لديّ شهادة جاهزة (ملف crt/pem + key) / I already have a certificate + key"
if [ "$IS_IP" = false ]; then
  echo "  3) نطاق + Let's Encrypt تلقائي (يتطلب DNS يشير للخادم والمنفذين 80/443) / Domain + automatic Let's Encrypt"
fi
ask CERT_MODE "الاختيار / choice" "${CERT_MODE:-1}" "" '^[123]$'
[ "$CERT_MODE" = "3" ] && [ "$IS_IP" = true ] && die "Let's Encrypt mode needs a domain name, not an IP"

mkdir -p "$CERT_DIR/public"; chmod 755 "$CERT_DIR" "$CERT_DIR/public"
case "$CERT_MODE" in
  1)
    CADDYFILE=Caddyfile.ip
    if [ -f "$CERT_DIR/server.crt" ] && openssl x509 -in "$CERT_DIR/server.crt" -noout -ext subjectAltName 2>/dev/null | grep -q "$PUBLIC_HOST" \
       && openssl x509 -in "$CERT_DIR/server.crt" -noout -checkend 2592000 >/dev/null; then
      info "Existing certificate for $PUBLIC_HOST is still valid — keeping it."
    else
      ask CERT_ORG "اسم الجهة في الشهادة / Organisation name in the certificate" "Jam3iyati"
      if [ ! -f "$CERT_DIR/ca.key" ]; then
        info "Creating private CA (10 years)…"
        openssl genrsa -out "$CERT_DIR/ca.key" 4096 2>/dev/null
        openssl req -x509 -new -key "$CERT_DIR/ca.key" -sha256 -days 3650 -out "$CERT_DIR/public/jam3iyati-ca.crt" \
          -subj "/O=$CERT_ORG/CN=$CERT_ORG Root CA" \
          -addext "basicConstraints=critical,CA:TRUE,pathlen:0" -addext "keyUsage=critical,keyCertSign,cRLSign"
      fi
      info "Issuing server certificate for $PUBLIC_HOST (825 days, the maximum phones accept)…"
      SAN="IP:$PUBLIC_HOST"; [ "$IS_IP" = false ] && SAN="DNS:$PUBLIC_HOST"
      openssl genrsa -out "$CERT_DIR/server.key" 2048 2>/dev/null
      openssl req -new -key "$CERT_DIR/server.key" -out "$CERT_DIR/server.csr" -subj "/O=$CERT_ORG/CN=$PUBLIC_HOST"
      printf 'basicConstraints=CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\nsubjectAltName=%s\n' "$SAN" > "$CERT_DIR/server.ext"
      openssl x509 -req -in "$CERT_DIR/server.csr" -CA "$CERT_DIR/public/jam3iyati-ca.crt" -CAkey "$CERT_DIR/ca.key" -CAserial "$CERT_DIR/ca.srl" -CAcreateserial \
        -out "$CERT_DIR/server.leaf.crt" -days 825 -sha256 -extfile "$CERT_DIR/server.ext" 2>/dev/null
      cat "$CERT_DIR/server.leaf.crt" "$CERT_DIR/public/jam3iyati-ca.crt" > "$CERT_DIR/server.crt"
      rm -f "$CERT_DIR/server.csr" "$CERT_DIR/server.ext" "$CERT_DIR/server.leaf.crt"
    fi
    ;;
  2)
    CADDYFILE=Caddyfile.ip
    ask CERT_FILE "مسار ملف الشهادة (مع السلسلة) / Path to certificate (full chain, PEM)" "${CERT_FILE:-}"
    ask KEY_FILE  "مسار ملف المفتاح الخاص / Path to private key (PEM)" "${KEY_FILE:-}"
    [ -f "$CERT_FILE" ] && [ -f "$KEY_FILE" ] || die "certificate or key file not found"
    [ "$(openssl x509 -noout -pubkey -in "$CERT_FILE" | openssl sha256)" = "$(openssl pkey -pubout -in "$KEY_FILE" | openssl sha256)" ] \
      || die "the key does not match the certificate"
    openssl x509 -in "$CERT_FILE" -noout -ext subjectAltName 2>/dev/null | grep -q "$PUBLIC_HOST" \
      || warn "The certificate's SAN does not mention $PUBLIC_HOST — browsers will reject it."
    cp "$CERT_FILE" "$CERT_DIR/server.crt"; cp "$KEY_FILE" "$CERT_DIR/server.key"
    ;;
  3)
    CADDYFILE=Caddyfile
    DOMAIN="$PUBLIC_HOST"
    ask ACME_EMAIL "بريد إشعارات Let's Encrypt / E-mail for Let's Encrypt" "${ACME_EMAIL:-}" "" '^[^@ ]+@[^@ ]+\.[^@ ]+$' "e-mail"
    [ "$HTTP_PORT" = "80" ] && [ "$HTTPS_PORT" = "443" ] || die "Let's Encrypt needs ports 80 and 443"
    ;;
esac
# Private keys readable by root only (the Caddy container runs as root); the public CA stays world-readable.
chmod 600 "$CERT_DIR/server.key" "$CERT_DIR/ca.key" 2>/dev/null || true
chmod 644 "$CERT_DIR/server.crt" "$CERT_DIR/public/"*.crt 2>/dev/null || true

# ── 3. database ──────────────────────────────────────────────────────────────
bold "3) قاعدة البيانات / Database (PostgreSQL)"
SAFE='^[A-Za-z0-9._~-]{12,128}$'
ask POSTGRES_DB       "اسم قاعدة البيانات / Database name" "${POSTGRES_DB:-jam3iyati}" "" '^[a-z_][a-z0-9_]{2,40}$' "lowercase letters, digits, _"
ask POSTGRES_USER     "اسم مستخدم قاعدة البيانات / Database username" "${POSTGRES_USER:-jam3iyati}" "" '^[a-z_][a-z0-9_]{2,40}$' "lowercase letters, digits, _"
ask POSTGRES_PASSWORD "كلمة مرور قاعدة البيانات / Database password (≥12: A-Z a-z 0-9 . _ ~ -)" "$(rand_hex 24)" secret "$SAFE" "≥12 chars, only A-Z a-z 0-9 . _ ~ -"
ask DB_EXPOSE "إتاحة منفذ قاعدة البيانات على الخادم المحلي فقط (127.0.0.1) لأدوات الإدارة؟ / Expose DB on 127.0.0.1 for admin tools? (y/n)" "${DB_EXPOSE:-n}" "" '^[yYnN]$'
if [[ "$DB_EXPOSE" =~ ^[yY]$ ]]; then
  ask DB_PORT "منفذ قاعدة البيانات / DB port (bound to 127.0.0.1 only)" "${DB_PORT:-5432}" "" '^[0-9]{2,5}$'
  port_free "$DB_PORT" || warn "Port $DB_PORT already in use."
fi

# ── 4. first super administrator ─────────────────────────────────────────────
bold "4) مدير المنصة الأول / First super administrator"
ask SUPERADMIN_NAME     "الاسم الكامل / Full name" "${SUPERADMIN_NAME:-}" "" '^.{3,120}$' "3–120 chars"
ask SUPERADMIN_PHONE    "رقم الهاتف (يُستخدم لتسجيل الدخول) / Mobile number (login)" "${SUPERADMIN_PHONE:-}" "" '^\+?[0-9]{8,15}$' "digits only, e.g. 0912345678"
ask SUPERADMIN_PASSWORD "كلمة المرور (≥12، حروف وأرقام) / Password (≥12, letters and digits)" "" secret
[[ ${#SUPERADMIN_PASSWORD} -ge 12 && "$SUPERADMIN_PASSWORD" =~ [A-Za-z] && "$SUPERADMIN_PASSWORD" =~ [0-9] ]] \
  || die "Super admin password must be ≥12 characters with letters and digits"

# ── 5. secrets, backups, optional integrations ───────────────────────────────
bold "5) الأسرار والنسخ الاحتياطي / Secrets & backups"
APP_SECRET="${APP_SECRET:-$(rand_hex 32)}"
ask BACKUP_PASSPHRASE "كلمة مرور تشفير النسخ الاحتياطية (احتفظ بها خارج الخادم!) / Backup encryption passphrase (store it off-server!)" "$(rand_hex 24)" secret '^.{16,}$' "≥16 chars"
ask RETENTION_DAYS "مدة الاحتفاظ بالنسخ بالأيام / Backup retention days" "${RETENTION_DAYS:-30}" "" '^[0-9]{1,4}$'
ask LIVEKIT_URL "رابط خادم البث المرئي LiveKit (اتركه فارغاً إن لم يوجد) / LiveKit URL (empty = video disabled)" "${LIVEKIT_URL:-none}"
[ "$LIVEKIT_URL" = "none" ] && LIVEKIT_URL=""
if [ -n "$LIVEKIT_URL" ]; then
  ask LIVEKIT_API_KEY "LiveKit API key" "${LIVEKIT_API_KEY:-}"
  ask LIVEKIT_API_SECRET "LiveKit API secret" "" secret
fi

# ── 6. write configuration ───────────────────────────────────────────────────
umask 077
q() { printf "%s='%s'\n" "$1" "$2"; }
{
  echo "# Generated by install.sh on $(date -u +%FT%TZ). Contains secrets — keep private (chmod 600)."
  q PUBLIC_HOST "$PUBLIC_HOST"
  q PUBLIC_ORIGIN "$PUBLIC_ORIGIN"
  q HTTP_PORT "$HTTP_PORT"
  q HTTPS_PORT "$HTTPS_PORT"
  q CADDYFILE "$CADDYFILE"
  q DOMAIN "${DOMAIN:-}"
  q ACME_EMAIL "${ACME_EMAIL:-}"
  q CERT_MODE "$CERT_MODE"
  echo
  q POSTGRES_DB "$POSTGRES_DB"
  q POSTGRES_USER "$POSTGRES_USER"
  q POSTGRES_PASSWORD "$POSTGRES_PASSWORD"
  q DB_EXPOSE "$DB_EXPOSE"
  q DB_PORT "${DB_PORT:-}"
  echo
  q APP_SECRET "$APP_SECRET"
  q CORS_ORIGINS "$PUBLIC_ORIGIN"
  q COOKIE_SECURE "true"
  q SESSION_TTL_HOURS "72"
  q MAX_UPLOAD_BYTES "8388608"
  q TRUST_PROXY "loopback,uniquelocal"
  q RATE_LIMIT_MAX "${RATE_LIMIT_MAX:-300}"
  echo
  q SUPERADMIN_NAME "$SUPERADMIN_NAME"
  q SUPERADMIN_PHONE "$SUPERADMIN_PHONE"
  q SUPERADMIN_PASSWORD "$SUPERADMIN_PASSWORD"
  echo
  q BACKUP_PASSPHRASE "$BACKUP_PASSPHRASE"
  q RETENTION_DAYS "$RETENTION_DAYS"
  echo
  q SMS_PROVIDER ""
  q VAPID_PUBLIC_KEY ""
  q VAPID_PRIVATE_KEY ""
  q LIVEKIT_URL "$LIVEKIT_URL"
  q LIVEKIT_API_KEY "${LIVEKIT_API_KEY:-}"
  q LIVEKIT_API_SECRET "${LIVEKIT_API_SECRET:-}"
  echo
  echo "# WhatsApp Business Platform (optional) — see docs/WHATSAPP.md"
  q WHATSAPP_TOKEN "${WHATSAPP_TOKEN:-}"
  q WHATSAPP_PHONE_NUMBER_ID "${WHATSAPP_PHONE_NUMBER_ID:-}"
  q WHATSAPP_INVITE_TEMPLATE "${WHATSAPP_INVITE_TEMPLATE:-jam3iyati_invite}"
  q WHATSAPP_TEMPLATE_LANGUAGE "${WHATSAPP_TEMPLATE_LANGUAGE:-ar}"
  q WHATSAPP_APP_SECRET "${WHATSAPP_APP_SECRET:-}"
  q WHATSAPP_VERIFY_TOKEN "${WHATSAPP_VERIFY_TOKEN:-}"
} > "$ENV_FILE"
chmod 600 "$ENV_FILE"
umask 022
info "Configuration written to $ENV_FILE (mode 600)."

COMPOSE=(docker compose -f docker-compose.yml)
if [[ "$DB_EXPOSE" =~ ^[yY]$ ]]; then
  cat > docker-compose.db-port.yml <<EOF
# Generated by install.sh: PostgreSQL reachable ONLY from the server itself (127.0.0.1).
services:
  db:
    ports: ["127.0.0.1:${DB_PORT}:5432"]
EOF
  COMPOSE+=(-f docker-compose.db-port.yml)
else
  rm -f docker-compose.db-port.yml
fi

# ── 7. firewall ──────────────────────────────────────────────────────────────
if command -v ufw >/dev/null && ufw status 2>/dev/null | grep -q "Status: active"; then
  ask OPEN_FW "فتح المنافذ $HTTP_PORT و $HTTPS_PORT في جدار الحماية ufw؟ / Open ports in ufw? (y/n)" "y" "" '^[yYnN]$'
  if [[ "$OPEN_FW" =~ ^[yY]$ ]]; then ufw allow "$HTTP_PORT/tcp"; ufw allow "$HTTPS_PORT/tcp"; fi
else
  warn "Make sure your cloud firewall / security group allows TCP $HTTP_PORT and $HTTPS_PORT (and NOT the database port)."
fi

# ── 8. build & start ─────────────────────────────────────────────────────────
bold "6) البناء والتشغيل / Build & start (first build takes several minutes)"
# Leftover containers from an earlier/partial run cause "container name already in use".
# Removing containers is safe: all data lives in named volumes, which are kept.
OLD_CONTAINERS="$(docker ps -aq --filter 'name=^jam3iyati-' || true)"
if [ -n "$OLD_CONTAINERS" ]; then
  info "Removing previous Jam3iyati containers (data volumes are kept)…"
  docker rm -f $OLD_CONTAINERS >/dev/null
fi
if docker volume inspect jam3iyati_pgdata >/dev/null 2>&1; then
  warn "An existing database volume (jam3iyati_pgdata) was found from a previous installation."
  ask WIPE_DB "حذف قاعدة البيانات والملفات السابقة والبدء من جديد؟ (كل البيانات ستُحذف) / Delete the previous database and files and start fresh? ALL DATA WILL BE LOST (yes/no)" "no" "" '^(yes|no)$' "type yes or no"
  if [ "$WIPE_DB" = "yes" ]; then
    docker volume rm jam3iyati_pgdata jam3iyati_storage >/dev/null 2>&1 || true
    info "Previous database and files deleted."
  else
    info "Keeping the existing database; its password will be synchronised with deploy/.env."
  fi
fi
"${COMPOSE[@]}" up -d --build

# PostgreSQL only applies POSTGRES_PASSWORD when the volume is first created. Keep the existing
# volume in sync with deploy/.env (local socket connections inside the db container are trusted).
for i in $(seq 1 30); do
  "${COMPOSE[@]}" exec -T db pg_isready -U "$POSTGRES_USER" -d "$POSTGRES_DB" >/dev/null 2>&1 && break
  sleep 2
done
if "${COMPOSE[@]}" exec -T db psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d postgres \
     -c "ALTER USER \"$POSTGRES_USER\" WITH PASSWORD '$POSTGRES_PASSWORD';" >/dev/null 2>&1; then
  info "Database password synchronised."
  "${COMPOSE[@]}" restart backend >/dev/null
else
  warn "Could not update the database password (the existing volume may use a different DB username)."
  warn "Either re-run and choose to delete the old database, or set POSTGRES_USER/POSTGRES_PASSWORD in deploy/.env to the old values."
fi

sleep 3
if [ "$(docker inspect -f '{{.State.Running}}' jam3iyati-caddy-1 2>/dev/null)" != "true" ]; then
  docker logs jam3iyati-caddy-1 2>&1 | tail -5 || true
  warn "The web server (Caddy) is not running. Most likely port $HTTP_PORT or $HTTPS_PORT is already used on this server:"
  ss -ltnp 2>/dev/null | grep -E ":($HTTP_PORT|$HTTPS_PORT) " || true
  die "Free those ports (e.g. systemctl stop nginx apache2) or re-run the installer with other ports."
fi
info "Waiting for the backend to become healthy…"
for i in $(seq 1 60); do
  if "${COMPOSE[@]}" exec -T backend node -e "fetch('http://127.0.0.1:4000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" 2>/dev/null; then ok=1; break; fi
  sleep 5
done
[ "${ok:-}" = 1 ] || die "Backend did not become healthy. Check: docker compose logs backend"

info "Creating the super administrator account…"
"${COMPOSE[@]}" run --rm backend node dist/db/seed.js --super-admin
# The password is no longer needed on disk.
sed -i 's/^SUPERADMIN_PASSWORD=.*/SUPERADMIN_PASSWORD=/' "$ENV_FILE"

# ── 9. verify & summary ──────────────────────────────────────────────────────
CODE="$(curl -sk -o /dev/null -w '%{http_code}' "https://127.0.0.1:$HTTPS_PORT/api/health" --resolve "$PUBLIC_HOST:$HTTPS_PORT:127.0.0.1" || true)"
bold "═══ تم التثبيت / Installation complete ═══"
echo "  التطبيق / App URL:          $PUBLIC_ORIGIN"
echo "  فحص الصحة / Health check:   $PUBLIC_ORIGIN/api/health  (local probe: HTTP $CODE)"
echo "  دخول المدير / Admin login:   $SUPERADMIN_PHONE  (the password you entered)"
echo "  الإعدادات / Config:          $ENV_FILE"
[[ "$DB_EXPOSE" =~ ^[yY]$ ]] && echo "  قاعدة البيانات / Database:  127.0.0.1:$DB_PORT  user=$POSTGRES_USER db=$POSTGRES_DB (server-local only)"
if [ "$CERT_MODE" = "1" ]; then
  echo
  bold "ثبّت شهادة الجهة على كل هاتف مرة واحدة / Install the CA certificate once on each device:"
  echo "  $HTTP_ORIGIN/jam3iyati-ca.crt"
  echo "  iPhone: افتح الرابط في Safari ← الإعدادات ← تم تنزيل ملف التعريف ← تثبيت،"
  echo "          ثم الإعدادات ← عام ← حول ← إعدادات الثقة بالشهادة ← فعّل الثقة الكاملة."
  echo "  Android: الإعدادات ← الأمان ← التشفير وبيانات الاعتماد ← تثبيت شهادة ← شهادة CA."
  echo "  Windows/Mac: import into 'Trusted Root Certification Authorities' / Keychain (Always Trust)."
  echo "  CA fingerprint (compare on the phone): $(openssl x509 -in "$CERT_DIR/public/jam3iyati-ca.crt" -noout -fingerprint -sha256 | cut -d= -f2)"
  warn "Back up $CERT_DIR/ca.key securely and off-server; it can issue certificates trusted by your users' phones."
fi
echo
warn "احفظ كلمة مرور تشفير النسخ الاحتياطية خارج الخادم / Store the backup passphrase off-server: see BACKUP_PASSPHRASE in $ENV_FILE"
info "Backups run daily into the 'backups' Docker volume. Copy them off-server (see docs/OPERATIONS.md)."
