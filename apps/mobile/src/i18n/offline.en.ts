import type offlineEl from './offline.el';

const offlineEn: typeof offlineEl = {
  banner: 'You are offline. Your changes are saved on this device.',
  pending_one: '{{count}} change waiting to sync',
  pending_other: '{{count}} changes waiting to sync',
  syncing: 'Syncing…',
  syncNow: 'Sync now',
  conflict: '"{{name}}" was changed by another member while you were offline. Their change was kept.',
  dropped: 'Your change to "{{name}}" could not be applied: {{reason}}',
  checkoutQueuedTitle: 'Saved on this device',
  checkoutQueuedBody: 'Your shopping will be completed and put away at home as soon as you are back online. Nothing else to do.',
  signOutPendingTitle: 'Some changes have not synced',
  signOutPendingBody_one: '{{count}} change has not been sent yet and will be lost if you sign out now. Connect to the internet and wait for it to sync.',
  signOutPendingBody_other: '{{count}} changes have not been sent yet and will be lost if you sign out now. Connect to the internet and wait for them to sync.',
  signOutAnyway: 'Sign out anyway',
  cancel: 'Cancel',
  savedOffline: 'Saved on this device; it will be sent when you are online',
};

export default offlineEn;
