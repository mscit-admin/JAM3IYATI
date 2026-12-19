export type PlanInfo = {
  id: string; code: string; name: string; description: string | null;
  maxOpenAssociations: number | null; maxSlotsPerAssociation: number | null; whatsappInvitesPerMonth: number | null; liveVideo: boolean;
  price: string | null; period: 'month' | 'year' | 'lifetime'; isDefault: boolean; isActive: boolean; sortOrder: number;
};
export const PERIOD_AR: Record<PlanInfo['period'], string> = { month: 'شهرياً', year: 'سنوياً', lifetime: 'دائمة' };
export const limitText = (n: number | null, unit = '') => (n === null ? 'بلا حد' : `${n}${unit}`);
