/** Arabic labels and consistent color tones for every status the backend returns. */
export type Tone = 'neutral' | 'brand' | 'success' | 'warning' | 'danger' | 'info' | 'violet';

type Entry = [label: string, tone: Tone];

const STATUS: Record<string, Record<string, Entry>> = {
  association: {
    draft: ['مسودة', 'neutral'], registration_open: ['التسجيل مفتوح', 'info'], registration_closed: ['التسجيل مغلق', 'warning'],
    active: ['نشطة', 'success'], suspended: ['موقوفة', 'danger'], completed: ['مكتملة', 'brand'], archived: ['مؤرشفة', 'neutral'],
  },
  application: { pending: ['قيد المراجعة', 'warning'], approved: ['مقبول', 'success'], rejected: ['مرفوض', 'danger'], cancelled: ['ملغى', 'neutral'] },
  contribution: {
    unpaid: ['غير مدفوع', 'neutral'], payment_submitted: ['تم إرسال دفعة', 'info'], under_review: ['قيد المراجعة', 'warning'],
    partially_paid: ['مدفوع جزئياً', 'warning'], fully_paid: ['مدفوع بالكامل', 'success'], overdue: ['متأخر', 'danger'], disputed: ['متنازع عليه', 'violet'],
  },
  payment: {
    submitted: ['مرسلة', 'info'], under_review: ['قيد المراجعة', 'warning'], approved: ['معتمدة', 'success'], rejected: ['مرفوضة', 'danger'],
    clarification_requested: ['مطلوب توضيح', 'violet'],
  },
  round: { open: ['مفتوحة', 'info'], partially_paid_out: ['صرف جزئي', 'warning'], settled: ['مسوّاة', 'success'] },
  draw: { scheduled: ['مجدولة', 'info'], live: ['مباشرة الآن', 'danger'], completed: ['مكتملة', 'success'], cancelled: ['ملغاة', 'neutral'] },
  swap: {
    pending_consent: ['بانتظار موافقة الطرف الآخر', 'warning'], pending_admin: ['بانتظار المدير', 'warning'], voting: ['قيد التصويت', 'info'],
    applied: ['مطبّق', 'success'], rejected: ['مرفوض', 'danger'], cancelled: ['ملغى', 'neutral'],
  },
  vote: { open: ['مفتوح', 'info'], closed: ['مغلق', 'neutral'], cancelled: ['ملغى', 'neutral'] },
  voteResult: { approved: ['تمت الموافقة', 'success'], rejected: ['مرفوض', 'danger'], no_quorum: ['لم يكتمل النصاب', 'warning'] },
  proposal: {
    pending_recipient: ['بانتظار موافقة المستحق', 'warning'], accepted: ['مقبول — جاهز للصرف', 'info'], rejected: ['مرفوض', 'danger'],
    disbursed: ['تم الصرف', 'success'], cancelled: ['ملغى', 'neutral'],
  },
  disbursement: {
    awaiting_confirmation: ['بانتظار تأكيد الاستلام', 'warning'], confirmed: ['تم تأكيد الاستلام', 'success'],
    partially_confirmed: ['استلام جزئي — اعتراض', 'violet'], disputed: ['متنازع عليه', 'danger'],
  },
  ad: {
    draft: ['مسودة', 'neutral'], scheduled: ['مجدول', 'info'], active: ['نشط', 'success'], paused: ['موقوف مؤقتاً', 'warning'],
    expired: ['منتهي', 'neutral'], cancelled: ['ملغى', 'danger'],
  },
  invoice: {
    unpaid: ['غير مدفوعة', 'warning'], partially_paid: ['مدفوعة جزئياً', 'info'], fully_paid: ['مدفوعة بالكامل', 'success'],
    overdue: ['متأخرة', 'danger'], void: ['ملغاة', 'neutral'],
  },
  collectionStatus: { unpaid: ['غير محصّل', 'warning'], partially_paid: ['محصّل جزئياً', 'info'], fully_paid: ['محصّل بالكامل', 'success'], overdue: ['متأخر', 'danger'] },
  user: { active: ['نشط', 'success'], suspended: ['موقوف', 'danger'] },
  advertiser: { active: ['نشط', 'success'], inactive: ['غير نشط', 'neutral'] },
  role: { admin: ['مدير الجمعية', 'brand'], member: ['عضو', 'neutral'] },
};

export function statusEntry(kind: keyof typeof STATUS | string, status: string | null | undefined): Entry {
  if (!status) return ['—', 'neutral'];
  return STATUS[kind]?.[status] ?? [status, 'neutral'];
}

export const PAYMENT_METHODS: Record<string, string> = {
  bank_transfer: 'تحويل مصرفي', bank_deposit: 'إيداع مصرفي', cash: 'نقداً', card: 'بطاقة مصرفية', other: 'أخرى',
};
export const DISBURSE_METHODS: Record<string, string> = { bank_transfer: 'تحويل مصرفي', cash: 'نقداً', cheque: 'صك', other: 'أخرى' };
export const COLLECTION_METHODS: Record<string, string> = { cash: 'نقداً', bank_deposit: 'إيداع مصرفي', bank_transfer: 'تحويل مصرفي', visa: 'فيزا', other: 'أخرى' };
export const PRICING_UNITS: Record<string, string> = { hour: 'ساعة', day: 'يوم', month: 'شهر', year: 'سنة' };
export const PARTIAL_POLICIES: Record<string, string> = { round_up: 'احتساب الوحدة الجزئية كاملة', prorate: 'احتساب نسبي للوحدة الجزئية' };
export const DRAW_METHODS: Record<string, string> = { full: 'قرعة كاملة لترتيب جميع الدورات', monthly: 'قرعة شهرية لكل دورة' };
export const PROPOSAL_KINDS: Record<string, string> = { full: 'صرف كامل', partial: 'صرف جزئي', settlement: 'تسوية المتبقي' };
export const VOTE_CHOICES: Record<string, string> = { approve: 'موافق', reject: 'رافض', abstain: 'ممتنع' };

export const ASSOC_REPORTS: Record<string, { title: string; desc: string }> = {
  summary: { title: 'ملخص الجمعية', desc: 'المتوقع والمحصّل والمصروف لكل دورة' },
  members: { title: 'قائمة الأعضاء', desc: 'الأعضاء والحصص وبيانات التواصل' },
  contributions: { title: 'كشف الأقساط الشهرية', desc: 'تفاصيل الالتزامات لكل عضو ودورة' },
  'member-history': { title: 'سجل مدفوعاتي', desc: 'الدفعات المرسلة وحالتها' },
  outstanding: { title: 'الأقساط المتأخرة والمستحقة', desc: 'تقرير خاص بمدير الجمعية' },
  draws: { title: 'نتائج القرعة', desc: 'النتائج الأصلية ومراجع التحقق' },
  votes: { title: 'سجل التصويت', desc: 'الاقتراحات والنتائج' },
  swaps: { title: 'سجل تبديل الأدوار', desc: 'طلبات التبديل وحالتها' },
  'partial-payouts': { title: 'الصرف الجزئي والتسويات', desc: 'مقترحات الصرف وحالاتها' },
  confirmations: { title: 'تأكيدات الاستلام', desc: 'المبالغ المحوّلة والمؤكدة' },
  settlement: { title: 'التسوية المالية', desc: 'المستحق والمصروف والمتبقي لكل دورة' },
  audit: { title: 'سجل التدقيق', desc: 'جميع الإجراءات على الجمعية' },
};

export const AD_REPORTS: Record<string, string> = {
  advertisers: 'دليل المعلنين', campaigns: 'جدول الحملات', active: 'الحملات النشطة', expired: 'الحملات المنتهية', invoices: 'الفواتير',
  collections: 'التحصيلات', outstanding: 'الأرصدة المستحقة', 'by-method': 'الإيرادات حسب طريقة الدفع', monthly: 'الإيرادات الشهرية', annual: 'الإيرادات السنوية',
};

export const AUDIT_ACTIONS: Record<string, string> = {
  'auth.login': 'تسجيل دخول', 'auth.login_failed': 'محاولة دخول فاشلة', 'user.register': 'تسجيل حساب', 'user.verify_phone': 'تفعيل الهاتف',
  'association.create': 'إنشاء جمعية', 'association.update': 'تعديل جمعية', 'association.status': 'تغيير حالة جمعية', 'association.activate': 'تفعيل جمعية',
  'association.assign_admin': 'تعيين مدير', 'application.create': 'طلب انضمام', 'application.approved': 'قبول طلب انضمام', 'application.rejected': 'رفض طلب انضمام',
  'payment.submit': 'إرسال دفعة', 'payment.approve': 'اعتماد دفعة', 'payment.reject': 'رفض دفعة', 'payment.clarify': 'طلب توضيح', 'payment.start_review': 'بدء مراجعة دفعة',
  'payment.evidence_view': 'عرض إيصال', 'draw.schedule': 'جدولة قرعة', 'draw.execute': 'تنفيذ قرعة', 'draw.cancel': 'إلغاء قرعة',
  'swap.request': 'طلب تبديل', 'swap.applied': 'تطبيق تبديل', 'voting.ballot': 'تصويت', 'voting.close': 'إغلاق تصويت', 'voting.create': 'إنشاء تصويت',
  'payout.propose': 'مقترح صرف', 'payout.disburse': 'تسجيل صرف', 'payout.receipt_confirm': 'تأكيد استلام', 'payout.receipt_dispute': 'اعتراض على مبلغ',
  'ad.create': 'إنشاء إعلان', 'ad.contract_approve': 'اعتماد عقد إعلان', 'ad.contract_amend': 'تعديل عقد إعلان', 'ad.invoice_issue': 'إصدار فاتورة',
  'ad.invoice_void': 'إلغاء فاتورة', 'ad.collection_record': 'تسجيل تحصيل', 'report.export': 'تصدير تقرير',
};
export const auditLabel = (a: string) => AUDIT_ACTIONS[a] ?? a;
