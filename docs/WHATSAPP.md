# واتساب للأعمال — دليل الإعداد | WhatsApp Business setup

> الحالة: **منفّذ ومختبَر مع خادم محاكاة**. لم يُختبر مع خوادم Meta الحقيقية، لأن ذلك يتطلب حسابك وقالباً معتمداً.
> Status: implemented and tested against a local stand-in for Meta's API; not yet tested against Meta itself.

## ما الذي يفعله | What it does

- مدير الجمعية (أو مدير المنصة) يُدخل أرقام الهواتف في بطاقة «التسجيل والدعوات»، فترسل المنصة لكل رقم **رسالة رسمية من رقم المنصة** فيها اسم الجمعية والقسط ومبلغ الاستلام ورمز الدعوة، مع زر **«انضم الآن»** يفتح صفحة الانضمام مباشرة.
- تُعرض حالة كل رسالة: قيد الإرسال ← أُرسلت ← وصلت ← قُرئت، أو فشلت مع السبب.
- يبقى زر «إرسال عبر واتساب» العادي متاحاً كبديل مجاني.

## الشروط | Requirements

1. **اسم نطاق (دومين) بشهادة موثوقة**: زر الرابط في القالب يجب أن يشير إلى عنوان مثل `https://jam3iyati.com/join/...`. لن يعمل الزر بشكل سليم مع عنوان IP وشهادة خاصة، وMeta ترفض استدعاء الـ webhook على شهادة غير موثوقة.
2. **حساب Meta Business** (business.facebook.com)، ويُفضَّل توثيقه (Business Verification) لرفع حدود الإرسال.
3. **رقم هاتف مخصص للمنصة** غير مسجّل حالياً في تطبيق واتساب العادي.
4. **قالب رسالة معتمد** من Meta.
5. **الرسوم**: تتقاضى Meta رسوماً على المحادثات التي تبدأها الشركة، حسب فئة القالب وبلد المستلم. راجع جدول الأسعار في صفحة WhatsApp Business Platform Pricing.
6. **موافقة المستلم**: سياسة Meta تشترط أن يكون المستلم قد وافق على تلقي رسائل منك. الدعوة تُرسل لأشخاص يعرفهم المدير ويطلبون الانضمام، فاحرص على ألا تُستخدم لأرقام عشوائية.

## الخطوات | Steps

### 1. إنشاء التطبيق والرقم
1. في **developers.facebook.com** أنشئ تطبيقاً من نوع **Business**، وأضف منتج **WhatsApp**.
2. في **WhatsApp ← API Setup** أضف رقم هاتف المنصة وأكّده برسالة/مكالمة.
3. انسخ **Phone number ID** → هذا هو `WHATSAPP_PHONE_NUMBER_ID`.

### 2. رمز وصول دائم (Access Token)
1. في **business.facebook.com ← Business Settings ← Users ← System users** أنشئ مستخدم نظام بصلاحية Admin.
2. أسند إليه التطبيق وحساب WhatsApp، ثم **Generate new token** بالصلاحيات: `whatsapp_business_messaging` و`whatsapp_business_management`، بلا تاريخ انتهاء.
3. هذا هو `WHATSAPP_TOKEN`. احفظه في مكان آمن ولا تشاركه.

### 3. قالب الرسالة
في **WhatsApp Manager ← Message templates ← Create template**:

| الحقل | القيمة |
|---|---|
| Name | `jam3iyati_invite` |
| Category | **Utility** (قد تعيد Meta تصنيفه Marketing) |
| Language | **Arabic** (`ar`) |
| Body | النص أدناه |
| Button | **Visit website** — النص: `انضم الآن` — النوع: **Dynamic** — الرابط: `https://نطاقك/join/{{1}}` — مثال: `HOSP2026` |

نص الرسالة (Body)، بالمتغيرات بهذا الترتيب تحديداً:

```
السلام عليكم،
تمت دعوتك للانضمام إلى جمعية {{1}} على منصة جمعيتي.
القسط الشهري: {{2}}
مبلغ الاستلام: {{3}}
رمز الدعوة: {{4}}
اضغط «انضم الآن» لعرض الجمعية وتقديم طلب الانضمام.
```

أمثلة المتغيرات عند التقديم: `{{1}}` = جمعية الأصدقاء، `{{2}}` = 1,000.000 د.ل، `{{3}}` = 10,000.000 د.ل، `{{4}}` = HOSP2026.

قدّم القالب وانتظر الموافقة (عادة دقائق إلى ساعات).

> إن غيّرت اسم القالب أو لغته، عدّل `WHATSAPP_INVITE_TEMPLATE` و`WHATSAPP_TEMPLATE_LANGUAGE`. المنصة ترسل دائماً 4 متغيرات في النص ومتغيراً واحداً (رمز الدعوة) في الزر.

### 4. إشعارات حالة التسليم (Webhook) — اختياري لكنه مُستحسن
1. اختر نصاً عشوائياً طويلاً → `WHATSAPP_VERIFY_TOKEN`.
2. من إعدادات التطبيق **App settings ← Basic** انسخ **App secret** → `WHATSAPP_APP_SECRET`.
3. في **WhatsApp ← Configuration ← Webhook**: Callback URL = `https://نطاقك/api/whatsapp/webhook`، Verify token = قيمة `WHATSAPP_VERIFY_TOKEN`، ثم اشترك في حقل **messages**.

### 5. الإعدادات على الخادم
أضف القيم إلى `deploy/.env`:

```
WHATSAPP_TOKEN='...'
WHATSAPP_PHONE_NUMBER_ID='...'
WHATSAPP_INVITE_TEMPLATE='jam3iyati_invite'
WHATSAPP_TEMPLATE_LANGUAGE='ar'
WHATSAPP_APP_SECRET='...'
WHATSAPP_VERIFY_TOKEN='...'
```

ثم أعد تشغيل الخلفية:

```bash
cd ~/projects/jam3iyati/deploy
F="-f docker-compose.yml"; [ -f docker-compose.db-port.yml ] && F="$F -f docker-compose.db-port.yml"
docker compose $F up -d backend
```

يظهر قسم «دعوة رسمية عبر واتساب للأعمال» في بطاقة الدعوات تلقائياً عند اكتمال `WHATSAPP_TOKEN` و`WHATSAPP_PHONE_NUMBER_ID`.

### 6. أول اختبار
أرسل دعوة لرقمك أنت. إن ظهر خطأ، فالسبب مكتوب بجانب الرقم في سجل الدعوات (مثلاً: القالب غير معتمد، أو الرقم غير مسموح به في وضع الاختبار).

## التفاصيل التقنية | Technical notes

- Endpoint: `POST /api/associations/:id/invitations/whatsapp` `{ phones: string[] }` (manager / platform admin, max 50 numbers, 5 calls/min). Numbers normalised to international form (`09…` → `2189…`), duplicates skipped.
- Graph API call: `POST {WHATSAPP_API_BASE}/{WHATSAPP_API_VERSION}/{PHONE_NUMBER_ID}/messages`, `type: template`, body params `[name, contribution, payout, code]`, URL button param `[code]`.
- Log: `GET /api/associations/:id/invitations/whatsapp`; table `whatsapp_messages`.
- Webhook: `GET /api/whatsapp/webhook` (verification handshake), `POST /api/whatsapp/webhook` authenticated with `X-Hub-Signature-256` (HMAC-SHA256 of the raw body with the app secret); statuses never move backwards (except to failed). It is the only state-changing route exempt from the CSRF header, because Meta signs it instead.
- Tests: `backend/test/whatsapp.test.ts`, `frontend/tests/e2e/10-whatsapp-business.spec.ts` (both against a local stand-in for Meta).
