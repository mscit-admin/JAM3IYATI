'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { ShieldCheck, Dices, Vote, Wallet } from 'lucide-react';
import { LinkButton } from '@/components/ui/Button';
import { useAuth } from '@/lib/auth';

const FEATURES = [
  { icon: <Wallet className="h-5 w-5" />, title: 'أقساط واضحة', text: 'ارفع إيصال التحويل من هاتفك وتابع اعتماده لحظة بلحظة.' },
  { icon: <Dices className="h-5 w-5" />, title: 'قرعة مباشرة عادلة', text: 'تُجرى القرعة على الخادم وتُعرض مباشرة للجميع مع بيانات تحقق.' },
  { icon: <Vote className="h-5 w-5" />, title: 'تصويت شفاف', text: 'تبديل الأدوار والقرارات المهمة تتم بتصويت الأعضاء.' },
  { icon: <ShieldCheck className="h-5 w-5" />, title: 'خصوصية مالية', text: 'لا يرى الأعضاء إلا الإجماليات، والتفاصيل الفردية لدى المدير فقط.' },
];

export default function Welcome() {
  const { user, loading } = useAuth();
  const router = useRouter();
  useEffect(() => { if (!loading && user) router.replace(user.isSuperAdmin ? '/admin' : '/associations'); }, [user, loading, router]);
  return (
    <div className="mx-auto max-w-3xl py-6 sm:py-12">
      <section className="text-center">
        <p className="inline-flex rounded-full bg-brand-100 px-3 py-1 text-xs font-bold text-brand-800 dark:bg-brand-900/60 dark:text-brand-100">الجمعيات المالية الدورية — بطريقة حديثة</p>
        <h1 className="mt-4 text-3xl font-black leading-tight text-slate-900 dark:text-white sm:text-5xl">جمعيتك… منظمة وآمنة وشفافة</h1>
        <p className="mx-auto mt-4 max-w-xl text-base leading-relaxed text-slate-600 dark:text-slate-300">
          جمعيتي تساعدك على إدارة الجمعية من الانضمام إلى آخر دورة: الأقساط والإيصالات، القرعة المباشرة، تبديل الأدوار بالتصويت، والصرف مع تأكيد الاستلام.
        </p>
        <div className="mx-auto mt-8 flex max-w-sm flex-col gap-3 sm:flex-row">
          <LinkButton href="/register" size="lg" block>إنشاء حساب جديد</LinkButton>
          <LinkButton href="/login" size="lg" variant="outline" block>تسجيل الدخول</LinkButton>
        </div>
      </section>
      <section className="mt-12 grid gap-3 sm:grid-cols-2" aria-label="مزايا جمعيتي">
        {FEATURES.map((f) => (
          <div key={f.title} className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-card dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-brand-100 text-brand-700 dark:bg-brand-900/60 dark:text-brand-200" aria-hidden>{f.icon}</div>
            <h2 className="font-extrabold">{f.title}</h2>
            <p className="mt-1 text-sm leading-relaxed text-slate-600 dark:text-slate-400">{f.text}</p>
          </div>
        ))}
      </section>
    </div>
  );
}
