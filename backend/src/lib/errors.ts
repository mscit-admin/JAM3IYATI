export class AppError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) {
    super(message);
  }
}
export const badRequest = (code: string, msg: string, details?: unknown) => new AppError(400, code, msg, details);
export const unauthorized = (msg = 'يجب تسجيل الدخول') => new AppError(401, 'UNAUTHENTICATED', msg);
export const forbidden = (msg = 'ليست لديك صلاحية لهذا الإجراء') => new AppError(403, 'FORBIDDEN', msg);
// Used for cross-tenant access: do not reveal whether the object exists.
export const notFound = (msg = 'العنصر غير موجود') => new AppError(404, 'NOT_FOUND', msg);
export const conflict = (code: string, msg: string) => new AppError(409, code, msg);
