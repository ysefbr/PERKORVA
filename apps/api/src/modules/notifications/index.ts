/** Public surface of the notifications module (plan §3.3 rule 1, §16). */
export {
  isoWeek,
  notificationTenants,
  rewardExpiringReminders,
  rewardUnlocked,
  reviewDigest,
  scheduleOutsideQuietHours,
  sendNotification,
  type NotifyDeps,
} from './notifications.service.js';
