/** Response shapes of the Jam3iyati backend (see backend/src/modules/*.ts). Money = "1234.500" strings. */
export type Money = string;

export type User = { id: string; fullName: string; phone: string; email: string | null; isSuperAdmin: boolean; phoneVerified: boolean };

export type VotingPolicy = { quorumPct: number; approvalPct: number; allowAbstain: boolean; durationHours: number; excludeSwapParties: boolean };
export type PartialPolicy = { enabled: boolean; minPercentOfExpected: number };

export type Association = {
  id: string; name: string; description: string | null; contribution: Money; expectedPayout: Money; currency: string;
  slotsCount: number; startDate: string; dueDay: number; durationMonths: number; drawMethod: 'full' | 'monthly'; capacity: number;
  votingPolicy: VotingPolicy; partialPayoutPolicy: PartialPolicy; status: string; rosterLocked: boolean; createdAt: string;
  inviteCode?: string; notes?: string | null;
};

export type MyAssociation = Association & { myRole: 'admin' | 'member'; mySlots: number };
export type MyApplication = { id: string; status: string; createdAt: string; decisionNote: string | null; association: { id: string; name: string } };

export type Dashboard = {
  association: Association; myRole: 'admin' | 'member'; platformView?: boolean; membersCount: number; totalRounds: number;
  currentRound: { id: string; roundNo: number; dueDate: string; status: string; recipientName: string | null; isMine: boolean } | null;
  nextRound: { roundNo: number; dueDate: string; recipientName: string | null } | null;
  collection: { expected: Money; collected: Money; remaining: Money; progressPct: number; disbursed: Money } | null;
  upcomingDraw: { id: string; drawType: string; roundNo: number | null; status: string; scheduledAt: string | null } | null;
  announcements: { id: string; title: string; body: string; createdAt: string }[];
  mySlots: { id: string; slotNo: number; assignedRound: number | null }[];
  myRemainingThisRound: Money | null;
  admin?: { pendingApplications: number; pendingSubmissions: number; overdueContributions: number; pendingSwaps: number };
};

export type Contribution = { id: string; roundNo: number; slotNo: number; amountDue: Money; amountPaid: Money; amountRemaining: Money; dueDate: string; status: string };

export type Evidence = { id: string; mimeType: string; size: number };
export type Payment = {
  id: string; contributionId: string; roundNo: number; amount: Money; paymentDate: string; bankName: string | null; transferRef: string | null;
  method: string; notes: string | null; status: string; reviewNote: string | null; reviewedAt: string | null; createdAt: string; evidence: Evidence[];
  member?: { id: string; fullName: string; phone: string };
};

export type Round = { roundNo: number; dueDate: string; status: string; expectedPayout: Money; recipientName: string | null; slotNo: number | null; changedBySwap: boolean };

export type DrawResult = { revealOrder: number; roundNo: number; slotNo: number; fullName: string };
export type DrawSession = {
  id: string; associationId: string; drawType: 'full' | 'monthly'; roundNo: number | null; status: 'scheduled' | 'live' | 'completed' | 'cancelled';
  phase: 'waiting' | 'countdown' | 'revealing' | 'done' | 'cancelled'; scheduledAt: string | null; executedAt: string | null;
  revealStartsAt: string | null; revealIntervalMs: number; countdownSeconds: number; serverNow: string;
  participants: { slotNo: number; fullName: string }[]; totalResults: number; results: DrawResult[];
  verification: { snapshotHash: string; seedHex: string; verificationRef: string } | null;
};

export type Swap = {
  id: string; status: string; reason: string; createdAt: string; rejectionReason: string | null; votingSessionId: string | null; appliedAt: string | null;
  requester: { userId: string; fullName: string; roundNo: number };
  target: { userId: string; fullName: string; roundNo: number; consentedAt: string | null };
};

export type Tally = { eligible: number; approve: number; reject: number; abstain: number; cast: number; quorumMet: boolean; result: string };
export type Vote = {
  id: string; subjectType: 'swap' | 'general'; subjectId: string | null; title: string; description: string | null; opensAt: string; closesAt: string;
  quorumPct: number; approvalPct: number; allowAbstain: boolean; eligibleCount: number; status: string; result: string | null; tally: Tally | null;
  myVote: string | null; votesCast: number; eligible: boolean;
};

export type PayoutState = {
  roundNo: number; status: string; recipientName: string | null; expected: Money; collected: Money; disbursed: Money; confirmed: Money;
  available: Money; remainingEntitlement: Money; uncollected: Money;
};
export type Proposal = {
  id: string; roundNo: number; kind: 'full' | 'partial' | 'settlement'; expected: Money; proposed: Money; note: string | null; status: string;
  recipientNote: string | null; recipientDecidedAt: string | null; createdAt: string; recipientName: string;
  disbursement: null | {
    id: string; amount: Money; method: string; reference: string | null; disbursedAt: string; status: string;
    confirmation: null | { amountReceived: Money; isDispute: boolean; note: string | null; confirmedAt: string; hasEvidence: boolean };
  };
};

export type Notification = { id: string; type: string; title: string; body: string; link: string | null; read: boolean; createdAt: string; association: { id: string; name: string } | null };

export type ReportData = { title: string; subtitle?: string; columns: { key: string; label: string; money?: boolean }[]; rows: Record<string, unknown>[]; summary?: { label: string; value: string }[] };

export type Advertiser = {
  id: string; name: string; contactPerson: string | null; phone: string | null; email: string | null; address: string | null; notes: string | null;
  status: string; hasLogo: boolean; adsCount?: number; invoiced?: Money; collected?: Money; outstanding?: Money;
};
export type Ad = {
  id: string; advertiser: { id: string; name: string }; title: string; description: string | null; hasBanner: boolean; destinationUrl: string | null;
  placement: string; sizeCode: string; width: number; height: number; startsAt: string; endsAt: string; pricingUnit: string; partialPolicy: string;
  unitPrice: Money; billableQuantity: string; gross: Money; discount: Money; charges: Money; total: Money; publicationStatus: string;
  contractApproved: boolean; contractApprovedAt: string | null; notes: string | null; invoiced?: Money; collected?: Money; collectionStatus: string; createdAt: string;
};
export type Invoice = {
  id: string; invoiceNo: string; advertiser: { id: string; name: string; phone: string | null; address: string | null; contactPerson: string | null };
  campaign: { id: string; title: string }; invoiceDate: string; dueDate: string; periodFrom: string; periodTo: string; width: number; height: number;
  pricingUnit: string; billableQuantity: string; unitPrice: Money; gross: Money; discount: Money; charges: Money; total: Money; collected: Money;
  outstanding: Money; status: string; notes: string | null; createdAt: string;
};
export type Collection = { id: string; invoiceId?: string; invoiceNo?: string; advertiserName?: string; amount: Money; collectedOn: string; method: string; reference: string | null; collectedBy: string; notes?: string | null; createdAt?: string };
export type Quote = { billableQuantity: string; unitPrice: Money; gross: Money; discount: Money; charges: Money; total: Money; duration: { days: number; hours: number; totalHours: number; totalMinutes: number } };
export type AdsConfig = {
  sizes: { code: string; labelAr: string; width: number; height: number; isActive: boolean }[];
  placements: { code: string; labelAr: string; description: string | null; isActive: boolean }[];
  rateCards: { id: string; placement: string; sizeCode: string; pricingUnit: string; unitPrice: Money; isActive: boolean }[];
};
