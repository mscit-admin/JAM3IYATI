# User Role & Permission Matrix

> Deliverable C. Every row is enforced **server-side** (API, database queries, Socket.IO rooms, file endpoints, reports). The UI only mirrors it.

Legend: ✅ allowed · ❌ denied · 🔒 own records only · 📊 aggregate only (no member identities)

| Capability | Super Administrator | Association Administrator | Association Member | Pending / rejected applicant |
|---|---|---|---|---|
| **Platform** |||||
| Create association | ✅ | ❌ (403) | ❌ | ❌ |
| Edit association configuration | ✅ (financial fields locked after roster lock) | ❌ | ❌ | ❌ |
| Assign / replace association administrator | ✅ | ❌ | ❌ | ❌ |
| Suspend / archive association | ✅ | ❌ | ❌ | ❌ |
| Manage platform users (create, suspend, grant super admin) | ✅ | ❌ | ❌ | ❌ |
| Platform settings, system status, backups | ✅ | ❌ | ❌ | ❌ |
| Platform-wide audit log | ✅ | ❌ | ❌ | ❌ |
| **Association access** |||||
| View association dashboard | metadata only via `/admin/associations/:id` | ✅ + private admin panel | 📊 | ❌ (404) |
| Open / close registration, activate (lock roster) | ✅ | ✅ (own association) | ❌ | ❌ |
| Review membership applications | ❌ | ✅ | ❌ | ❌ |
| Member list | — | ✅ incl. phone & e-mail | names & roles only | ❌ |
| Edit member slots / remove member (before roster lock) | ❌ | ✅ | ❌ | ❌ |
| Announcements / group notifications | ❌ | ✅ | read | ❌ |
| **Contributions & payments** |||||
| View own obligations & payment history | — | 🔒 | 🔒 | ❌ |
| Submit payment + receipt | ❌ | 🔒 (if holds slots) | 🔒 | ❌ |
| View receipt images | ❌ | ✅ (own association) | 🔒 | ❌ |
| Approve / reject / request clarification | ❌ | ✅ | ❌ | ❌ |
| Outstanding contributions per member | ❌ | ✅ | ❌ (403) | ❌ |
| Collection progress | — | ✅ detailed | 📊 | ❌ |
| Send private reminders | ❌ | ✅ | ❌ | ❌ |
| **Draws** |||||
| Create / start / cancel draw | ❌ | ✅ | ❌ | ❌ |
| Watch live draw, see results, verification bundle | ❌ | ✅ | ✅ | ❌ |
| Repeat an executed draw | ❌ | ❌ (409) | ❌ | ❌ |
| Broadcast camera/microphone | ❌ | ✅ (LiveKit publish token) | ❌ (subscribe only) | ❌ |
| **Swaps & voting** |||||
| Request swap of own assigned round | ❌ | 🔒 | 🔒 | ❌ |
| Consent to swap | ❌ | 🔒 (target only) | 🔒 (target only) | ❌ |
| Review swap / open vote / close vote / create general proposal | ❌ | ✅ | ❌ | ❌ |
| Vote | ❌ (cannot vote on behalf of anyone) | if eligible | if eligible | ❌ |
| **Payouts** |||||
| See round payout state | ❌ | ✅ all rounds + who owes | 🔒 rounds where recipient (no debtor names) | ❌ |
| Create payout proposal | ❌ | ✅ | ❌ | ❌ |
| Accept / reject partial payout | ❌ | 🔒 (if recipient) | 🔒 (recipient only) | ❌ |
| Record disbursement | ❌ | ✅ (only after recipient acceptance for partial) | ❌ | ❌ |
| Confirm receipt / dispute | ❌ (cannot confirm on behalf) | 🔒 (only if recipient) | 🔒 (recipient only) | ❌ |
| **Reports** |||||
| Association reports: summary, members, contributions, outstanding, partial payouts, confirmations, settlement, audit | ❌ | ✅ | ❌ (403) | ❌ |
| Association reports: draws, votes, swaps, own member history | ❌ | ✅ | ✅ (own history only) | ❌ |
| **Advertising** (completely separate funds) |||||
| Advertisers, ads, sizes, rate cards, contracts, amendments | ✅ | ❌ | ❌ | ❌ |
| Invoices (issue, void, PDF), collections | ✅ | ❌ | ❌ | ❌ |
| Advertising analytics & reports | ✅ | ❌ | ❌ | ❌ |
| See served banners | ✅ | ✅ | ✅ | ✅ (signed-in) |

## Explicit prohibitions (all tested)

* The Super Administrator has **no membership** in associations by default, so association endpoints return 404 for them: they cannot vote, approve payments, confirm receipts or act as a member. There is no impersonation feature.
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
