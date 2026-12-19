# User Role & Permission Matrix

> Deliverable C. Every row is enforced **server-side** (API, database queries, Socket.IO rooms, file endpoints, reports). The UI only mirrors it.

Legend: ✅ allowed · ❌ denied · 🔒 own records only · 📊 aggregate only (no member identities)

## Model (revised December 2026, at the owner's request)

* **Every user** can create associations and manages **only** the associations they created or that were assigned to them. A user can be a manager of some associations and a member of others at the same time, and a member of an association they manage (participation shares).
* **Assigning management:** an association's manager can hand management to one of its members or to any registered user by exact phone number; the platform administrator can assign any user. Each association has exactly one manager. The previous manager stays as an ordinary member if they hold shares, otherwise they leave the association.
* **Platform administrator:** highest authority. Sees **every** association and everything in it (members and contact data, payments and receipts, outstanding balances, draws, votes, payouts, reports, audit) and can perform any management action, without being a member. The only limit: they cannot act **as a member on someone else's behalf** (pay, vote, consent to a swap, accept a partial payout, confirm receipt) — those actions are always checked against the acting user's own records.
* Platform setting `usersCanCreateAssociations` (default on). Platform admins are notified of each new association.

## Plans (packages) — limits per user

Limits come from the user's plan (platform admins are unlimited). "Open associations" = associations the user currently manages that are not completed or archived; handing management over frees the slot.

| Plan (default values, editable) | Open associations | Shares per association | Official WhatsApp invites / month | Live video broadcast | Price |
|---|---|---|---|---|---|
| مجانية (default) | 3 | 12 | — | — | free |
| أساسية | 5 | 24 | 100 | — | 50 LYD / month |
| احترافية | 20 | 60 | 500 | ✅ | 150 LYD / month |
| مؤسسات | unlimited | unlimited | unlimited | ✅ | by agreement |

The platform admin assigns a plan after recording the payment (manual recording, no card processing); one active subscription per user; on expiry the user returns to the free plan and existing associations keep running. Users see their plan and usage on «باقتي» and can request an upgrade over WhatsApp to the support number in platform settings.

| Capability | Super Administrator (platform) | Association manager (creator or assignee) | Association member | Pending / rejected applicant |
|---|---|---|---|---|
| **Platform** |||||
| Create association | ✅ (and may appoint any user as manager) | ✅ any signed-in user — the creator becomes the manager (platform switch + per-user limit) | ✅ same | ✅ same |
| Edit association configuration | ✅ every association (financial fields locked after roster lock) | ✅ own association | ❌ | ❌ |
| Assign / replace association administrator | ✅ every association | ✅ hand over own association (to a member or any user by phone) | ❌ | ❌ |
| Suspend / archive association | ✅ | ❌ | ❌ | ❌ |
| Manage platform users (create, suspend, grant super admin) | ✅ | ❌ | ❌ | ❌ |
| Platform settings, system status, backups | ✅ | ❌ | ❌ | ❌ |
| Platform-wide audit log | ✅ | ❌ | ❌ | ❌ |
| **Association access** |||||
| View association dashboard | ✅ every association | ✅ + private admin panel | 📊 | ❌ (404) |
| Open / close registration, activate (lock roster) | ✅ | ✅ (own association) | ❌ | ❌ |
| Review membership applications | ✅ every association | ✅ | ❌ | ❌ |
| Member list | ✅ every association | ✅ incl. phone & e-mail | names & roles only | ❌ |
| Edit member slots / remove member (before roster lock) | ✅ every association | ✅ | ❌ | ❌ |
| Announcements / group notifications | ✅ every association | ✅ | read | ❌ |
| **Contributions & payments** |||||
| View own obligations & payment history | 🔒 own records only | 🔒 | 🔒 | ❌ |
| Submit payment + receipt | 🔒 own records only | 🔒 (if holds slots) | 🔒 | ❌ |
| View receipt images | ✅ every association | ✅ (own association) | 🔒 | ❌ |
| Approve / reject / request clarification | ✅ every association | ✅ | ❌ | ❌ |
| Outstanding contributions per member | ✅ every association | ✅ | ❌ (403) | ❌ |
| Collection progress | ✅ every association | ✅ detailed | 📊 | ❌ |
| Send private reminders | ✅ every association | ✅ | ❌ | ❌ |
| **Draws** |||||
| Create / start / cancel draw | ✅ every association | ✅ | ❌ | ❌ |
| Watch live draw, see results, verification bundle | ✅ every association | ✅ | ✅ | ❌ |
| Repeat an executed draw | ❌ | ❌ (409) | ❌ | ❌ |
| Broadcast camera/microphone | ✅ every association | ✅ (LiveKit publish token) | ❌ (subscribe only) | ❌ |
| **Swaps & voting** |||||
| Request swap of own assigned round | 🔒 own records only | 🔒 | 🔒 | ❌ |
| Consent to swap | 🔒 own records only | 🔒 (target only) | 🔒 (target only) | ❌ |
| Review swap / open vote / close vote / create general proposal | ✅ every association | ✅ | ❌ | ❌ |
| Vote | ❌ (cannot vote on behalf of anyone) | if eligible | if eligible | ❌ |
| **Payouts** |||||
| See round payout state | ✅ every association | ✅ all rounds + who owes | 🔒 rounds where recipient (no debtor names) | ❌ |
| Create payout proposal | ✅ every association | ✅ | ❌ | ❌ |
| Accept / reject partial payout | 🔒 own records only | 🔒 (if recipient) | 🔒 (recipient only) | ❌ |
| Record disbursement | ✅ every association | ✅ (only after recipient acceptance for partial) | ❌ | ❌ |
| Confirm receipt / dispute | 🔒 own records only | 🔒 (only if recipient) | 🔒 (recipient only) | ❌ |
| **Reports** |||||
| Association reports: summary, members, contributions, outstanding, partial payouts, confirmations, settlement, audit | ✅ every association | ✅ | ❌ (403) | ❌ |
| Association reports: draws, votes, swaps, own member history | ✅ every association | ✅ | ✅ (own history only) | ❌ |
| **Advertising** (completely separate funds) |||||
| Advertisers, ads, sizes, rate cards, contracts, amendments | ✅ | ❌ | ❌ | ❌ |
| Invoices (issue, void, PDF), collections | ✅ | ❌ | ❌ | ❌ |
| Advertising analytics & reports | ✅ | ❌ | ❌ | ❌ |
| See served banners | ✅ | ✅ | ✅ | ✅ (signed-in) |

## Super administrator in their own associations (tested)

A super administrator is also an ordinary user. In their own right they can:

* create an association and appoint **themselves** as its administrator (button «أنا» in the create form), with full association-admin powers there;
* hold participation shares in that same association (`adminSlots` at creation, or «تعديل الحصص» on the members page before activation), and so pay contributions, vote, receive their turn and confirm their own receipt like any member;
* join other people's associations with an invite code, where they are an ordinary member without admin powers;
* follow all of this on the personal dashboard «لوحتي» (`GET /api/me/dashboard`).

What stays prohibited is acting **on behalf of others**: no impersonation, no voting for someone else, no confirming another member's receipt, and no access to associations they do not belong to (404). Approving their own payment as association admin is allowed but flagged `selfApproval: true` in the audit log.

## Explicit prohibitions (all tested)

* The Super Administrator oversees and can manage every association, but member actions (pay, vote, consent, accept a partial payout, confirm receipt) are only possible on their **own** records. There is no impersonation feature.
* An association manager has no rights in associations they neither manage nor belong to (404).
* Voter identity is always taken from the authenticated session; any `userId` in a ballot body is ignored.
* Only the scheduled recipient can accept a partial payout or confirm receipt — not the admin, not the super admin.
* Association administrators of association A have no rights in association B (404).
* An administrator approving their **own** payment is allowed (otherwise participating admins could never be credited) but is flagged `selfApproval: true` in the audit log for oversight.

## Default voting policy (configurable per association)

Until final rules are approved, every association is created with:

| Setting | Default | Meaning |
|---|---|---|
| `quorumPct` | 50 | At least 50 % of eligible voters must cast a ballot (abstentions count toward quorum). |
| `approvalPct` | 51 | Of decisive ballots (approve + reject), at least 51 % must approve. |
| `allowAbstain` | true | Members may abstain. |
| `durationHours` | 72 | Voting closes automatically after 72 hours (or earlier when everyone has voted, or when the admin closes it). |
| `excludeSwapParties` | false | The two members involved in a swap may vote. |
| Eligible voters | all members holding participation slots at the time the vote opens. |

## Default partial payout policy

`enabled: true`, `minPercentOfExpected: 50` — an administrator cannot propose a partial payout below half of the expected payout. Recipient consent is always mandatory for partial payouts (not configurable).
