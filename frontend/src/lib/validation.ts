export function validatePassword(p: string): string | null {
  if (p.length < 10) return 'كلمة المرور يجب أن تكون 10 أحرف على الأقل';
  if (!/[A-Za-z؀-ۿ]/.test(p) || !/\d/.test(p)) return 'يجب أن تحتوي كلمة المرور على حروف وأرقام';
  return null;
}
