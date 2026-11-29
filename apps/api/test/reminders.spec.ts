import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, it } from 'node:test';
import { addDays, todayInTimeZone } from '@freshhome/shared';
import webpush from 'web-push';
import { NotifierService } from '../src/notifications/notifier.service.js';
import { ReminderService } from '../src/notifications/reminder.service.js';
import { client, grantPlan, registerUser, startTestApp, type TestContext } from './helpers.js';

let ctx: TestContext;
let api: ReturnType<typeof client>;
let reminders: ReminderService;
let notifier: NotifierService;
let pushed: Array<{ endpoint: string; payload: { title: string; body: string; url: string } }>;
let pushStatus: Record<string, number>;

before(async () => {
  const vapid = webpush.generateVAPIDKeys(); // throwaway keys for this test run only
  ctx = await startTestApp({ WEB_PUSH_PUBLIC_KEY: vapid.publicKey, WEB_PUSH_PRIVATE_KEY: vapid.privateKey });
  api = client(ctx.baseUrl);
  reminders = ctx.app.get(ReminderService);
  notifier = ctx.app.get(NotifierService);
  notifier.sender = async (sub, payload) => {
    const status = pushStatus[sub.endpoint] ?? 201;
    if (status >= 400) throw Object.assign(new Error('push failed'), { statusCode: status });
    pushed.push({ endpoint: sub.endpoint, payload: JSON.parse(payload) });
    return { statusCode: status };
  };
});
after(() => ctx.close());
beforeEach(() => {
  pushed = [];
  pushStatus = {};
});

const today = () => todayInTimeZone('Europe/Athens');
/** A moment on today's (Athens) date at the given UTC hour — Athens is UTC+2/UTC+3. */
const at = (utcHour: number, dayOffset = 0) => new Date(`${addDays(today(), dayOffset)}T${String(utcHour).padStart(2, '0')}:00:00.000Z`);

async function family() {
  const owner = await registerUser(api, 'Μαρία');
  await grantPlan(ctx, owner.userId, 'FAMILY');
  const h = (await api('POST', '/households', { token: owner.token, body: { name: 'Σπίτι' } })).body;
  const member = await registerUser(api, 'Γιώργος');
  const inv = await api('POST', `/households/${h.id}/invitations`, { token: owner.token, body: {} });
  await api('POST', '/households/join', { token: member.token, body: { code: inv.body.code } });
  return { owner, member, householdId: h.id as string };
}
const addBatch = (f: Awaited<ReturnType<typeof family>>, name: string, days: number | null) =>
  api('POST', `/households/${f.householdId}/inventory`, { token: f.owner.token, body: { name, ...(days == null ? {} : { expiresOn: addDays(today(), days) }) } });
const inbox = (userId: string, kind: string) => ctx.prisma.notification.findMany({ where: { userId, kind }, orderBy: { createdAt: 'asc' } });

describe('notification settings', () => {
  it('returns defaults, saves changes, validates and is member-only', async () => {
    const f = await family();
    const d = await api('GET', `/me/notification-settings?householdId=${f.householdId}`, { token: f.member.token });
    assert.equal(d.status, 200, JSON.stringify(d.body));
    assert.deepEqual([d.body.expiryRemindersOn, d.body.reminderDays, d.body.digestTime, d.body.quietHoursStart, d.body.quietHoursEnd], [true, [7, 3, 1, 0], '09:00', '22:00', '08:00']);
    assert.equal(d.body.push.configured, true);
    assert.ok(d.body.push.publicKey);

    const body = { householdId: f.householdId, expiryRemindersOn: true, reminderDays: [1, 3, 3], digestTime: '18:30', lowStockOn: false, quietHoursStart: null, quietHoursEnd: '08:00' };
    const s = await api('PUT', '/me/notification-settings', { token: f.member.token, body });
    assert.equal(s.status, 200, JSON.stringify(s.body));
    assert.deepEqual(s.body.reminderDays, [3, 1], 'deduplicated, sorted');
    assert.deepEqual([s.body.quietHoursStart, s.body.quietHoursEnd], [null, null], 'half a range clears both');
    assert.equal((await api('PUT', '/me/notification-settings', { token: f.member.token, body: { ...body, digestTime: '25:00' } })).status, 400);
    const outsider = await registerUser(api, 'Ξένος');
    assert.equal((await api('GET', `/me/notification-settings?householdId=${f.householdId}`, { token: outsider.token })).status, 404);
  });
});

describe('expiry digest', () => {
  it('goes out once a day at the chosen time with the items due on the configured days', async () => {
    const f = await family();
    await addBatch(f, 'Γιαούρτι', 0);
    await addBatch(f, 'Γάλα', 1);
    await addBatch(f, 'Φέτα', 3);
    await addBatch(f, 'Βούτυρο', 7);
    await addBatch(f, 'Ρύζι', 10); // not on a reminder day
    await addBatch(f, 'Ντομάτες', -1); // expired yesterday: mentioned once
    await addBatch(f, 'Μέλι', null); // no date

    await reminders.tick(at(5)); // 07:00–08:00 Athens: quiet hours and before 09:00
    assert.equal((await inbox(f.owner.userId, 'EXPIRY_DIGEST')).length, 0);

    await reminders.tick(at(9)); // 11:00–12:00 Athens
    const [n] = await inbox(f.owner.userId, 'EXPIRY_DIGEST');
    assert.ok(n, 'owner got a digest');
    assert.equal(n.title, 'Λήγουν σύντομα: 5 προϊόντα');
    assert.match(n.body, /^Ντομάτες \(έληξε\), Γιαούρτι \(σήμερα\), Γάλα \(αύριο\), Φέτα \(σε 3 μέρες\) και 1 ακόμη$/);
    assert.equal((n.data as { url: string }).url, '/pantry');
    assert.equal((await inbox(f.member.userId, 'EXPIRY_DIGEST')).length, 1, 'every member');

    await reminders.tick(at(10));
    await reminders.tick(at(15));
    assert.equal((await inbox(f.owner.userId, 'EXPIRY_DIGEST')).length, 1, 'once per day, even across ticks');
  });

  it('respects opt-out, the chosen days, quiet hours, and sends nothing when nothing is due', async () => {
    const f = await family();
    await addBatch(f, 'Γιαούρτι', 2);
    const base = { householdId: f.householdId, expiryRemindersOn: true, reminderDays: [2], digestTime: '09:00', lowStockOn: true };
    await api('PUT', '/me/notification-settings', { token: f.member.token, body: { ...base, expiryRemindersOn: false, quietHoursStart: null, quietHoursEnd: null } });
    await api('PUT', '/me/notification-settings', { token: f.owner.token, body: { ...base, quietHoursStart: '09:00', quietHoursEnd: '14:00' } });

    await reminders.tick(at(9)); // 11:00–12:00 Athens: inside the owner's quiet hours
    assert.equal((await inbox(f.owner.userId, 'EXPIRY_DIGEST')).length, 0, 'deferred');
    await reminders.tick(at(13)); // 15:00–16:00 Athens
    assert.equal((await inbox(f.owner.userId, 'EXPIRY_DIGEST')).length, 1, 'sent after quiet hours');
    assert.equal((await inbox(f.member.userId, 'EXPIRY_DIGEST')).length, 0, 'opted out');

    const quiet = await family();
    await addBatch(quiet, 'Ρύζι', 30);
    await reminders.tick(at(9));
    assert.equal((await inbox(quiet.owner.userId, 'EXPIRY_DIGEST')).length, 0, 'nothing due → no message');
  });

  it('pushes to the member’s browsers and forgets endpoints the push service reports gone', async () => {
    const f = await family();
    await addBatch(f, 'Γάλα', 1);
    const good = `https://push.example.test/${randomUUID()}`;
    const gone = `https://push.example.test/${randomUUID()}`;
    for (const endpoint of [good, gone]) {
      const r = await api('POST', '/me/push-subscriptions', { token: f.owner.token, body: { endpoint, keys: { p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM', auth: 'tBHItJI5svbpez7KI4CCXg' } } });
      assert.equal(r.status, 201, JSON.stringify(r.body));
    }
    assert.equal((await api('POST', '/me/push-subscriptions', { token: f.owner.token, body: { endpoint: 'http://insecure.test/x', keys: { p256dh: 'a', auth: 'b' } } })).status, 400);
    pushStatus[gone] = 410;

    await reminders.tick(at(9));
    assert.equal(pushed.length, 1);
    assert.equal(pushed[0]!.endpoint, good);
    assert.deepEqual(pushed[0]!.payload, { title: 'Λήγουν σύντομα: 1 προϊόν', body: 'Γάλα (αύριο)', url: '/pantry', tag: 'EXPIRY_DIGEST' });
    assert.equal(await ctx.prisma.pushSubscription.count({ where: { endpoint: gone } }), 0, 'expired endpoint removed');

    const t = await api('POST', '/me/push-subscriptions/test', { token: f.owner.token });
    assert.equal(t.body.sent, 1);
    const del = await api('DELETE', `/me/push-subscriptions?endpoint=${encodeURIComponent(good)}`, { token: f.owner.token });
    assert.equal(del.body.removed, 1);
  });
});

describe('trial reminders', () => {
  async function trial(daysLeft: number, extra: Record<string, unknown> = {}) {
    const u = await registerUser(api, 'Ελένη');
    const price = await ctx.prisma.planPrice.findUniqueOrThrow({ where: { id: '0193a000-0000-7000-8000-000000000021' } });
    const start = at(10);
    const sub = await ctx.prisma.subscription.create({
      data: {
        userId: u.userId,
        planId: price.planId,
        priceId: price.id,
        stripeSubscriptionId: `sub_test_${randomUUID()}`,
        status: 'TRIALING',
        trialStart: start,
        trialEnd: new Date(start.getTime() + daysLeft * 86_400_000),
        lastEventAt: start,
        ...extra,
      },
    });
    return { u, sub };
  }

  it('reminds 7, 3 and 1 days before the first charge, each exactly once, with the real price', async () => {
    const { u } = await trial(6.5);
    await reminders.tick(at(10));
    let n = await inbox(u.userId, 'TRIAL_REMINDER');
    assert.equal(n.length, 1);
    assert.equal(n[0]!.title, 'Η δωρεάν δοκιμή λήγει σε 7 μέρες');
    assert.match(n[0]!.body, /4,99\s€, μηνιαία/);
    assert.match(n[0]!.body, /ακυρώσετε/);
    await reminders.tick(at(11));
    assert.equal((await inbox(u.userId, 'TRIAL_REMINDER')).length, 1);

    await reminders.tick(at(10, 4)); // 2.5 days left
    await reminders.tick(at(10, 6)); // 0.5 days left
    n = await inbox(u.userId, 'TRIAL_REMINDER');
    assert.deepEqual(n.map((x) => x.title), ['Η δωρεάν δοκιμή λήγει σε 7 μέρες', 'Η δωρεάν δοκιμή λήγει σε 3 μέρες', 'Η δωρεάν δοκιμή λήγει αύριο']);
    await reminders.tick(at(10, 8)); // trial over
    assert.equal((await inbox(u.userId, 'TRIAL_REMINDER')).length, 3);
  });

  it('a late start sends only the nearest reminder; cancelled trials and quiet hours get none', async () => {
    const late = await trial(2);
    await reminders.tick(at(10));
    assert.deepEqual((await inbox(late.u.userId, 'TRIAL_REMINDER')).map((x) => x.title), ['Η δωρεάν δοκιμή λήγει σε 3 μέρες']);
    await reminders.tick(at(11));
    assert.equal((await inbox(late.u.userId, 'TRIAL_REMINDER')).length, 1, 'the superseded 7-day one never goes out late');

    const cancelled = await trial(2, { cancelAtPeriodEnd: true });
    await reminders.tick(at(10));
    assert.equal((await inbox(cancelled.u.userId, 'TRIAL_REMINDER')).length, 0);

    const night = await trial(2);
    await reminders.tick(at(21)); // 23:00–00:00 Athens
    assert.equal((await inbox(night.u.userId, 'TRIAL_REMINDER')).length, 0, 'not at night');
  });
});
