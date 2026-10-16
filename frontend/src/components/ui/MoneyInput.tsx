'use client';
import { forwardRef, type InputHTMLAttributes, type ReactNode } from 'react';
import { Input } from './Field';
import { CURRENCY, normalizeDigits } from '@/lib/money';

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'> & {
  value: string; onChange: (v: string) => void; label?: ReactNode; error?: string; hint?: ReactNode; wrapperClassName?: string;
};

/** Text-based decimal input (never a float). Accepts Arabic-Indic digits, up to 3 decimals. */
export const MoneyInput = forwardRef<HTMLInputElement, Props>(function MoneyInput({ value, onChange, ...rest }, ref) {
  return (
    <Input ref={ref} inputMode="decimal" autoComplete="off" dir="ltr" placeholder="0.000" suffix={CURRENCY} value={value}
      className="text-left tabular-nums"
      onChange={(e) => {
        const v = normalizeDigits(e.target.value).replace(/[^\d.]/g, '');
        const [i, ...f] = v.split('.');
        const next = f.length ? `${i.slice(0, 12)}.${f.join('').slice(0, 3)}` : i.slice(0, 12);
        onChange(next);
      }}
      {...rest} />
  );
});
