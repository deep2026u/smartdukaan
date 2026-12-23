import { planCodeOf } from './plans.js';

/** Whether an announcement is meant for this shop. Used both to count shops and to deliver. */
export function announcementReaches({ targetType, targetValue }, shop) {
  const target = String(targetValue || '').trim().toLowerCase();
  if (targetType === 'plan') return planCodeOf(shop.plan) === planCodeOf(target);
  if (targetType === 'location') {
    return [shop.stateName, shop.city].some((place) => {
      const name = String(place || '').trim().toLowerCase();
      return Boolean(target && name && name.includes(target));
    });
  }
  if (targetType === 'shops') {
    return target.split(',').some((id) => id.trim() === shop.businessId.toLowerCase());
  }
  return true;
}
