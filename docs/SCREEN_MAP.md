# Mobile Screen Map

> Deliverable B. All 50 requested screens are implemented in `frontend/src/app`. Screenshots from a 390×844 mobile viewport are in [`screenshots/`](screenshots/).

```mermaid
flowchart TD
  W[1 الترحيب /] --> L[2 الدخول /login]
  W --> R[3 إنشاء حساب /register] --> V[5 التفعيل /verify]
  L --> F[4 الاستعادة /forgot]
  L --> HOME{role}
  HOME -->|member| MA[37 جمعياتي /associations]
  HOME -->|super admin| PD[6 لوحة المنصة /admin]
  MA --> J[/join/CODE] 
  MA --> AD[38 لوحة الجمعية /associations/:id]
  AD --> C[39 أقساطي] --> P[40-41 الدفع ورفع الإيصال]
  AD --> PH[42 سجل المدفوعات]
  AD --> DS[43 جدول الاستلام]
  AD --> DV[44 القرعة المباشرة]
  AD --> SW[45 تبديل الدور]
  AD --> VO[46 التصويت]
  AD --> PO[47-48 الصرف الجزئي وتأكيد الاستلام]
  AD -->|admin| AA[23-36 إدارة الجمعية]
  PD --> PA[7-12 الجمعيات والمستخدمون والإعدادات]
  PD --> ADS[13-21 الإعلانات]
  PD --> AU[22 سجل التدقيق]
```

| # | Screen | Route | Role |
|---|---|---|---|
| 1 | Welcome | `/` | public |
| 2 | Login | `/login` | public |
| 3 | Registration | `/register` | public |
| 4 | Password recovery | `/forgot` | public |
| 5 | Account verification | `/verify` | signed-in |
| 6 | Platform dashboard | `/admin` | super admin |
| 7 | Association list | `/admin/associations` | super admin |
| 8 | Create association | `/admin/associations/new` | super admin |
| 9–10 | Edit association · assign administrator · status | `/admin/associations/[id]` | super admin |
| 11 | User management | `/admin/users` | super admin |
| 12 | Platform settings & system status | `/admin/settings` | super admin |
| 13 | Advertiser list | `/admin/advertisers` | super admin |
| 14 | Advertiser form / profile | `/admin/advertisers/new`, `/admin/advertisers/[id]` | super admin |
| 15 | Advertisement list | `/admin/ads` | super admin |
| 16 | Create / manage advertisement (quote, approve, amend, renew) | `/admin/ads/new`, `/admin/ads/[id]` | super admin |
| 17 | Banner sizes | `/admin/ads/sizes` | super admin |
| 18 | Advertising pricing | `/admin/ads/pricing` | super admin |
| 19 | Invoices (printable, PDF) | `/admin/invoices`, `/admin/invoices/[id]` | super admin |
| 20 | Collections | `/admin/collections` | super admin |
| 21 | Ad analytics & reports | `/admin/ads/reports` | super admin |
| 22 | Audit records | `/admin/audit` | super admin |
| 23 | Association dashboard (admin panel) | `/associations/[id]` | association admin |
| 24 | Membership applications | `/associations/[id]/admin/applications` | association admin |
| 25 | Member list | `/associations/[id]/admin/members` | association admin |
| 26 | Payment submissions | `/associations/[id]/admin/payments` | association admin |
| 27 | Payment review | `/associations/[id]/admin/payments/[pid]` | association admin |
| 28 | Outstanding contributions | `/associations/[id]/admin/outstanding` | association admin |
| 29 | Draw setup | `/associations/[id]/admin/draws` | association admin |
| 30–31 | Live draw control & results | `/associations/[id]/draws/[sid]` (host controls) | association admin |
| 32 | Swap requests | `/associations/[id]/admin/swaps` | association admin |
| 33 | Voting management | `/associations/[id]/admin/votes` | association admin |
| 34–35 | Partial payout proposals & payout tracking | `/associations/[id]/admin/payouts`, `…/payouts/[roundNo]` | association admin |
| 36 | Association reports | `/associations/[id]/reports` | admin (members see public reports) |
| 37 | My associations (+ join by code) | `/associations`, `/join/[code]` | member |
| 38 | Association details | `/associations/[id]` | member |
| 39 | My contributions | `/associations/[id]/my/contributions` | member |
| 40–41 | Submit payment & upload receipt (camera/gallery) | `/associations/[id]/pay/[cid]` | member |
| 42 | Payment history (+ clarification replies) | `/associations/[id]/my/payments` | member |
| 43 | Draw schedule | `/associations/[id]/schedule` | member |
| 44 | Live draw viewer | `/associations/[id]/draws`, `/associations/[id]/draws/[sid]` | member |
| 45 | Swap request | `/associations/[id]/swaps` | member |
| 46 | Voting | `/associations/[id]/votes`, `…/votes/[vid]` | member |
| 47–48 | Partial payout approval & recipient confirmation | `/associations/[id]/payouts`, `…/payouts/[roundNo]` | recipient |
| 49 | Notifications | `/notifications` | all |
| 50 | My profile | `/profile` | all |

Navigation: fixed bottom bar on phones with three contexts — member (جمعياتي · الإشعارات · حسابي), inside an association (الرئيسية · أقساطي · القرعة · التصويت · المزيد), super admin (اللوحة · الجمعيات · الإعلانات · المستخدمون · المزيد); side navigation on desktop. Ad slots appear only on `/associations`, the association dashboard footer and `/notifications` — never on payment, review, draw, voting, payout or confirmation screens.

Reusable components (`frontend/src/components/ui`): Button, IconButton, Input/TextArea/Select/Switch/RadioCards, MoneyInput (BigInt-safe), DateTimeInput (Tripoli time), Card/StatCard/FinancialSummary/KeyValue, ProgressBar, Badge/StatusBadge, DataList (cards on mobile, table on desktop), Tabs/FilterChips, EmptyState/ErrorState/Skeleton/Alert/Toast, BottomSheet/ConfirmDialog (reason field, type-to-confirm), ImageUpload (camera + gallery), Countdown, PageHeader, BarChart/DonutChart (SVG), CopyButton, AdSlot.
