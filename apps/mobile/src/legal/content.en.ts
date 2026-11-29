import type { LegalContent } from './types';

/** English translation of the Greek legal texts (the Greek version prevails). DRAFT: lawyer review required. */
const legalEn: LegalContent = {
  terms: {
    title: 'Terms of use',
    intro: 'These terms apply to your use of the FreshHome app and its subscriptions. By signing up you accept them. The Greek version prevails.',
    sections: [
      { title: '1. Who we are', body: ['The service is provided by {{operatorName}}, {{address}}, VAT no. {{vatNumber}}, GEMI no. {{gemiNumber}}.', 'Contact: {{email}} · phone {{phone}}.'] },
      {
        title: '2. The service',
        body: [
          'FreshHome is a web app (PWA) for shared shopping lists, tracking what you have at home and its expiry dates, spending and budgets, reminders and product details from barcode scanning.',
          'Expiry reminders, nutrition facts and allergen flags are aids. They rely on what you enter and on public databases that may be incomplete. They are not medical or dietary advice and do not guarantee that a product is safe for you. Always check the label on the pack.',
        ],
      },
      {
        title: '3. Your account',
        body: [
          'You must be at least 15 years old to create an account. Younger family members may use the app only with the consent and under the responsibility of their parent or guardian.',
          'Give accurate details, keep your password secret and tell us if you suspect unauthorised use. Each account belongs to one person.',
        ],
      },
      {
        title: '4. Households and sharing',
        body: [
          'A household owner can invite members (on the Family plan), set their permissions and remove them. Everything entered in a household (lists, pantry, purchases, budget) is visible to all its members.',
          'If you leave or are removed, what you added to the shared household stays there.',
        ],
      },
      {
        title: '5. Subscriptions, free trial and payments',
        body: [
          'Plans, prices and the number of accounts each plan covers are shown on the "Subscription" page before you buy. Prices include VAT.',
          'Each person is entitled to one free trial, of the length shown before purchase. You are not charged during the trial. When it ends, the subscription starts and is charged automatically unless you cancel before the trial ends. We remind you 7, 3 and 1 day before.',
          'The subscription renews automatically at the end of each period (month or year) until you cancel. You can cancel at any time under "Subscription"; access continues until the end of the period you paid for.',
          'Payments are processed by Stripe. We do not store card details.',
          'If a payment fails, access continues for a short grace period so you can update your payment method; after that it is restricted until the subscription is paid.',
          'Price changes are announced in advance and apply from the next billing period. You can cancel before they apply.',
        ],
      },
      {
        title: '6. Right of withdrawal',
        body: [
          'As a consumer you may withdraw from the contract within 14 days of concluding it, without giving a reason, by cancelling the subscription or writing to {{email}}.',
          'Nothing is charged during the free trial. If you asked for the paid service to start within the 14 days and then withdraw, we refund what you paid, keeping only a proportionate amount for the time the service was provided.',
        ],
      },
      {
        title: '7. Changing plans',
        body: [
          'You can change plans under "Subscription". If a household owner moves from Family to Personal, or the Family subscription ends, the other members’ access is paused; accounts and data are not deleted, and access returns if Family is restored.',
        ],
      },
      { title: '8. Acceptable use', body: ['You may not use the service for unlawful purposes, bypass security measures, overload the systems, access other people’s data or resell the service.'] },
      {
        title: '9. Third-party data',
        body: ['Product details (name, nutrition, allergens, Nutri-Score) come from Open Food Facts, an open database under the ODbL licence maintained by volunteers. We show them as published; they may be incomplete or out of date.'],
      },
      {
        title: '10. Availability and changes',
        body: ['We make reasonable efforts to keep the service available, but it may be interrupted for maintenance or because of faults. We may improve or change features; we will tell you in advance about material changes that affect you.'],
      },
      {
        title: '11. Liability',
        body: [
          'We are liable as provided by law. To the extent permitted, we are not liable for loss arising from third-party information or from decisions based solely on the app’s reminders or flags.',
          'Nothing in these terms limits your rights as a consumer or our liability for intent or gross negligence.',
        ],
      },
      {
        title: '12. Ending',
        body: [
          'You can delete your account at any time in the settings; any active subscription is cancelled immediately so you are not charged again.',
          'We may suspend or close an account that seriously breaches these terms, telling you unless the law or security reasons prevent it.',
        ],
      },
      { title: '13. Changes to these terms', body: ['If we change these terms materially, you will be asked to accept them in the app before continuing. If you disagree, you can cancel your subscription and delete your account.'] },
      {
        title: '14. Governing law and disputes',
        body: [
          'Greek law applies, without affecting the rights you have as a consumer under the law of your country of residence. For any complaint, please write to us first at {{email}}.',
          'You may also contact the Hellenic Consumer Ombudsman or the General Secretariat of Commerce and Consumer Protection, and the competent courts.',
        ],
      },
    ],
  },

  privacy: {
    title: 'Privacy policy',
    intro: 'We explain what data we process, why, and your rights under the General Data Protection Regulation (GDPR) and Greek Law 4624/2019. The Greek version prevails.',
    sections: [
      { title: '1. Controller', body: ['{{operatorName}}, {{address}}, VAT no. {{vatNumber}}. Data protection contact: {{email}}.', 'Data protection officer (if appointed): {{dpoEmail}}.'] },
      {
        title: '2. What we process',
        body: [
          '• Account: email, name, language, time zone and password (stored only as an Argon2id hash). For administrators, the two-step verification secret is stored encrypted.',
          '• Household content: lists, items at home and expiry dates, purchases and prices you enter, budgets, names you give to barcodes.',
          '• Settings: notification preferences, quiet hours, language and appearance.',
          '• Allergens that matter to you (health data): only if you set them and give explicit consent. Only you see them.',
          '• Subscription and payments: plan, status, amounts and invoices. Card details are handled only by Stripe; we never see or store them.',
          '• Technical: details of your sign-ins (browser type) for account security, and your browser’s notification address if you turn notifications on. We do not store IP addresses in our database; the hosting provider’s logs may contain them temporarily for security.',
          'We do not use analytics, advertising or commercial profiling, and we do not sell data.',
        ],
      },
      {
        title: '3. Purposes and legal bases',
        body: [
          '• Providing the service, account, household, subscription: performance of a contract (Art. 6(1)(b) GDPR).',
          '• Keeping payment records: legal obligation (Art. 6(1)(c)).',
          '• Security, preventing abuse, logging administrator actions: legitimate interests (Art. 6(1)(f)).',
          '• Allergens: explicit consent (Art. 9(2)(a)). You can withdraw it at any time; the data is deleted immediately.',
          '• Device notifications: with your browser permission, which you can withdraw.',
        ],
      },
      {
        title: '4. Who receives data',
        body: [
          '• Members of your household see the shared content and your name next to what you add.',
          '• Processors acting for us: hosting provider (Railway, region: {{hostingRegion}}), Stripe for payments, {{emailProvider}} for sending email.',
          '• Notifications are delivered through your browser’s push service (e.g. Google, Apple, Mozilla) with encrypted content.',
          '• Open Food Facts: when you look up a barcode, our server sends only the barcode number; no personal data.',
          'We do not disclose data to anyone else unless the law requires it.',
        ],
      },
      {
        title: '5. Transfers outside the EEA',
        body: ['Where a provider processes data outside the European Economic Area, this happens with appropriate GDPR safeguards, such as an adequacy decision (e.g. the EU-US Data Privacy Framework) or standard contractual clauses.'],
      },
      {
        title: '6. How long we keep data',
        body: [
          '• For as long as your account exists. When you delete it, your data is deleted from our database immediately; households shared with other members stay with them.',
          '• Backups rotate and are deleted within {{backupRetention}}.',
          '• Payment records are kept for as long as tax law requires, detached from your account.',
          '• Sign-in sessions expire automatically (up to 60 days with "Remember me").',
        ],
      },
      {
        title: '7. Your rights',
        body: [
          'You have the rights of access, rectification, erasure, restriction, objection and portability. You can export all your data (JSON) and delete your account yourself in the app; for anything else write to {{email}}.',
          'You also have the right to lodge a complaint with the Hellenic Data Protection Authority (www.dpa.gr).',
        ],
      },
      {
        title: '8. Security',
        body: ['All connections are encrypted (HTTPS). Passwords are stored only as hashes, access to each household’s data is checked on every request, and administrators need two-step verification. No method is perfectly secure; if a breach affects you, we will inform you as the law requires.'],
      },
      { title: '9. Children', body: ['The service is intended for people aged 15 and over. Younger family members may use it only with the consent of their parent or guardian.'] },
      { title: '10. Automated decisions', body: ['We do not make decisions about you based solely on automated processing, and we do not create profiles.'] },
      { title: '11. Changes', body: ['If this policy changes materially, we will tell you in the app.'] },
    ],
  },

  storage: {
    title: 'Storage on your device (cookies)',
    intro: 'FreshHome uses only what is strictly necessary for it to work. There are no analytics, advertising or third-party tracking cookies, so we do not show a consent banner.',
    sections: [
      { title: 'Sign-in cookie', body: ['One cookie (fh_rt) keeps you signed in. Page scripts cannot read it; it is sent only to our server to renew your sign-in and expires when you sign out, or after up to 60 days with "Remember me".'] },
      {
        title: 'Local storage',
        body: [
          '• Your profile (name, email, language), so the app opens even without a connection.',
          '• Your preferences (language, appearance).',
          '• For use without signal: your latest lists and items at home (up to 7 days) and changes waiting to sync.',
          'All of this is deleted when you sign out.',
        ],
      },
      { title: 'App files', body: ['The service worker stores only the app’s files (code, icons) so it opens quickly. It does not store your data.'] },
      { title: 'How to remove them', body: ['Sign out of the app, or clear the site’s data in your browser settings.'] },
    ],
  },
};

export default legalEn;
