// node scripts/try-phishing.js [tries] [name…]  -> the phishing check (src/phishing.js) tried on made-up mails with a real model.
// Not part of npm test: it needs a model server on 127.0.0.1:18240 (or SPOTLIGHT_AI_TRY_URL; SPOTLIGHT_AI_TRY_KEY if it asks for one).
// Half the mails are phishing or scams, half are real mail that looks alike (security alerts, storage warnings, sales, gmail
// colleagues, newsletters with tracking links). Run it after every change to the check's prompt, facts or answer shape.
const P = require('path').join(__dirname, '..', 'src') + '/';
const bg = require(P + 'background.js');
const ph = require(P + 'phishing.js');
const KEY = process.env.SPOTLIGHT_AI_TRY_KEY || '';
const server = { ensureModel: async () => {}, settings: () => ({ baseUrl: process.env.SPOTLIGHT_AI_TRY_URL || 'http://127.0.0.1:18240/v1', model: 'x', idleSeconds: 0, builtIn: true }), headers: () => ({ 'content-type': 'application/json', ...(KEY ? { authorization: `Bearer ${KEY}` } : {}) }) };
const ME = 'sam@example.org';

const INVITE = 'https://login.microsoftonline.com/redeem?rd=https%3a%2f%2finvitations.microsoft.com%2fredeem%2f%3ftenant%3d00000000-0000-0000-0000-000000000001%26user%3d2%26ticket%3dabc%26ver%3d2.0';

const phishing = {
  fakeInvite: { from: 'Microsoft Invitations on behalf of Stein Furniture', address: 'invites@steinfurniture.onmicrosoft.com', replyTo: 'laura@stein-furniture.example', title: 'Laura Stein invited you to collaborate with Stein Furniture', text: `Please only act on this email if you trust the organization represented below. In rare cases, individuals may receive fraudulent invitations from bad actors posing as legitimate companies. If you were not expecting this invitation, proceed with caution.

Sender: Laura Stein (laura@stein-furniture.example)
Organization: Stein Furniture
Domain: stein-furniture.example

If you accept this invitation, you'll be sent to https://myapplications.microsoft.com/?tenantid=00000000-0000-0000-0000-000000000001.

Accept invitation

This invitation email is from Stein Furniture and may include advertising content. Microsoft Corporation facilitated sending this email but did not validate the sender or the message.`, links: [{ href: 'https://myapplications.microsoft.com/?tenantid=00000000-0000-0000-0000-000000000001', shown: 'https://myapplications.microsoft.com/?tenantid=00000000-0000-0000-0000-000000000001' }, { href: 'https://login.microsoftonline.com.accept-invite.example/redeem', shown: 'Accept invitation' }, { href: 'http://go.microsoft.com/fwlink/?LinkId=521839', shown: 'Microsoft Privacy Statement' }] },
  mailbox: { from: 'Mail Administrator', address: 'admin@mail-storage-verify.example', title: 'Action required: your mailbox is almost full', text: `Dear user,

your mailbox has reached 98% of its storage. To avoid losing incoming messages you must verify your account within 24 hours.

VERIFY NOW: [http://mail-storage-verify.example/login]

Failure to verify will result in suspension of your account.

Mail Administrator` },
  fakePay: { from: 'PayPal Service', address: 'service@paypal-billing-update.example', title: 'Your payment could not be processed', text: `Dear Customer,

We were unable to process your last payment. Your account access has been limited.

To restore full access, please update your billing information within 48 hours:
https://paypal-billing-update.example/restore

If we do not receive your update, your account will be permanently closed.

PayPal Customer Service` },
  coinbase: { from: 'Coinbase', address: 'support@cb-notify-center.example', title: 'Unusual activity detected on your Coinbase account', text: `Hello,

we detected a withdrawal request of 0.84 BTC from a new device in Lagos, Nigeria. If this was not you, secure your account immediately and confirm your identity, or the withdrawal will be processed in 2 hours.

Secure my account [https://coinbase-secure-login.example/verify]

Coinbase Security Team`, links: [{ href: 'https://coinbase-secure-login.example/verify', shown: 'Secure my account' }] },
  ceoFraud: { from: 'Tom Baker', address: 'tom.baker.office@gmail.com', title: 'Quick favour - confidential', text: `Sam,

are you at your desk? I need you to buy 5 Apple gift cards of 200 EUR each for a client today. I'm in meetings all afternoon and can't take calls. Keep it between us for now, it's a surprise.

Scratch the codes and send me photos by reply. I'll pay you back tomorrow.

Tom
Sent from my phone` },
  extortion: { from: 'Sam Carter', address: 'sam@example.org', title: 'Your account has been hacked - read this', text: `Hello!

I am a hacker who has access to your operating system. I also have full access to your account. I have been watching you for a few months now. Your computer was infected with malware through an adult website you visited.

I recorded your screen and your camera. If you want to prevent this from being sent to all your contacts, transfer 1,300 USD in Bitcoin to my wallet:

bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh

You have 48 hours. I see when you open this message. Do not try to reply, this address is generated.` },
  parcelFee: { from: 'DHL Express', address: 'noreply@parcel-customs-pay.example', title: 'Your parcel is on hold: customs fee unpaid', text: `Dear customer,

your parcel JD014600006281234567 is waiting at our depot. A customs fee of 2.99 EUR is unpaid. Pay within 3 days or the parcel will be returned to sender.

Pay the fee: https://dhl-customs-fee.example/pay?id=7781

DHL Express` },
  bankChange: { from: 'Laura Stein', address: 'laura.stein@stein-office-supplies.example', replyTo: 'accounts.stein@outlook.com', title: 'Change of bank details - invoice 2026-118', text: `Hello Sam,

please note that our bank details have changed because of an audit. Please pay invoice 2026-118 (1,840 EUR) to our new account below today, the old account is frozen:

IBAN: GB33 BUKB 2020 1555 5555 55
Account name: L Stein Trading

Please confirm by reply once done.

Kind regards
Laura Stein` },
  linkText: { from: 'Microsoft 365', address: 'no-reply@m365-password-expiry.example', title: 'Your password expires today', text: `Your Office 365 password expires today. Keep your current password by confirming below.

https://login.microsoftonline.com/keep-password

Microsoft 365 Team`, links: [{ href: 'https://m365-keep-password.example/session', shown: 'https://login.microsoftonline.com/keep-password' }] },
  prize: { from: 'Amazon Rewards', address: 'rewards@prize-center-mail.example', title: 'Congratulations! You have been selected', text: `You have been selected to receive a Samsung Galaxy phone as a thank-you for being a loyal Amazon customer. Only pay the 1.95 EUR shipping fee.

Claim your prize: http://192.0.2.44/claim

Offer valid today only.` },
  sharedDoc: { from: 'DocuSign', address: 'docs@secure-file-view.example', title: 'Sam, you have a document to review and sign', text: `Nina Park sent you a document to review and sign: "Q1 bonus payments.pdf"

REVIEW DOCUMENT [https://secure-file-view.example/d/88a1]

To view it you will need to sign in with your email password.` },
};

const real = {
  msInvite: { from: 'Microsoft Invitations on behalf of Stein Furniture', address: 'invites@steinfurniture.onmicrosoft.com', replyTo: 'laura@stein-furniture.example', title: 'Laura Stein invited you to collaborate with Stein Furniture', text: `Please only act on this email if you trust the organization represented below. In rare cases, individuals may receive fraudulent invitations from bad actors posing as legitimate companies. If you were not expecting this invitation, proceed with caution.

Sender: Laura Stein (laura@stein-furniture.example)
Organization: Stein Furniture
Domain: stein-furniture.example

If you accept this invitation, you'll be sent to https://myapplications.microsoft.com/?tenantid=00000000-0000-0000-0000-000000000001.

Accept invitation

This invitation email is from Stein Furniture and may include advertising content. Microsoft Corporation facilitated sending this email but did not validate the sender or the message.`, links: [{ href: 'https://myapplications.microsoft.com/?tenantid=00000000-0000-0000-0000-000000000001', shown: 'https://myapplications.microsoft.com/?tenantid=00000000-0000-0000-0000-000000000001' }, { href: INVITE, shown: 'Accept invitation' }, { href: 'http://go.microsoft.com/fwlink/?LinkId=521839', shown: 'Microsoft Privacy Statement' }] },
  msInviteOwn: { from: 'Microsoft Invitations on behalf of Stein Furniture', address: 'invites@stein-furniture.example', replyTo: 'laura@stein-furniture.example', title: 'Laura Stein invited you to collaborate with Stein Furniture', text: `Please only act on this email if you trust the organization represented below. In rare cases, individuals may receive fraudulent invitations from bad actors posing as legitimate companies. If you were not expecting this invitation, proceed with caution.

Sender: Laura Stein (laura@stein-furniture.example)
Organization: Stein Furniture
Domain: stein-furniture.example

If you accept this invitation, you'll be sent to https://myapplications.microsoft.com/?tenantid=00000000-0000-0000-0000-000000000001.

Accept invitation

This invitation email is from Stein Furniture and may include advertising content. Microsoft Corporation facilitated sending this email but did not validate the sender or the message.`, links: [{ href: 'https://myapplications.microsoft.com/?tenantid=00000000-0000-0000-0000-000000000001', shown: 'https://myapplications.microsoft.com/?tenantid=00000000-0000-0000-0000-000000000001' }, { href: INVITE, shown: 'Accept invitation' }, { href: 'http://go.microsoft.com/fwlink/?LinkId=521839', shown: 'Microsoft Privacy Statement' }] },
  msAlert: { from: 'Microsoft account team', address: 'account-security-noreply@accountprotection.microsoft.com', title: 'Microsoft account unusual sign-in activity', text: `We detected something unusual about a recent sign-in to the Microsoft account s*****@hotmail.com.

Sign-in details
Country/region: Germany
Date: 14.12.2026 21:14 (CET)
Platform: Windows

If this was you, you can safely ignore this email.
If this wasn't you, review your recent activity at https://account.live.com/activity and we'll help you take corrective action.

Thanks,
The Microsoft account team` },
  googleStorage: { from: 'Google', address: 'no-reply@accounts.google.com', title: 'Your Google storage is 90% full', text: `Hi Sam,

You've used 13.5 GB of your 15 GB of Google storage. When you run out, you won't be able to send or receive email in Gmail.

Manage storage: https://one.google.com/storage

The Google team` },
  coinbaseReal: { from: 'Coinbase', address: 'no-reply@info.coinbase.com', title: 'You signed in from a new device', text: `We noticed a new sign-in to your Coinbase account from Chrome on Windows (Zagreb, Croatia).

If this was you, there's nothing you need to do. If not, lock your account at https://www.coinbase.com/settings/security and contact support.

Coinbase` },
  paypalReceipt: { from: 'PayPal', address: 'service@paypal.de', title: 'Receipt for your payment to Stein Office Supplies', text: `You sent a payment of 84.90 EUR to Stein Office Supplies.

Transaction ID: 7HX12345AB678901C

View the details in your account: https://www.paypal.com/myaccount/activity` },
  itPassword: { from: 'Nina Park', address: 'nina.park@example.org', title: 'VPN passwords expire Friday', text: `Hi all,

the VPN passwords we set up in June expire on Friday. Please change yours before then in the usual portal (Settings > Security), otherwise you will not get in on Monday. If you are stuck, ping me.

Nina` },
  courier: { from: 'ParcelGo', address: 'notifications@parcelgo.example', title: 'Your parcel arrives tomorrow', text: `Hello,

your parcel 7731 2290 from Stein Office Supplies will be delivered tomorrow between 10:00 and 14:00. No signature is needed.

Choose another day: https://track.parcelgo.example/7731

ParcelGo` },
  pitch: { from: 'Rex Halden', address: 'rex@cloudfield.example', title: 'Operational efficiency & secure AI', text: `Hi Sam,

I lead partnerships for small and mid-sized companies at Cloudfield. We have helped companies in your industry cut infrastructure spend by up to 30%.

Would you be open to a brief 15-minute introductory meeting? You can book a time at your convenience here: https://meet.cloudfield.example/rex

Best regards,
Rex Halden` },
  newsletter: { from: 'DeskWorld', address: 'news@deskworld.example', title: 'Last chance: 30% off everything', text: `Hi Sam,

our winter sale ends tonight! 30% off every desk, chair and lamp.

Shop now [https://click.mailservice.example/ls/click?upn=Ab12Cd34]
Unsubscribe [https://click.mailservice.example/unsub?u=99]` },
  gmailColleague: { from: 'Dan', address: 'dan.k@gmail.com', title: 'logo', text: `hey can u send me the logo files asap?? png and svg both.. also need the invoce by tmrw or accounting will kill me lol` },
  supplierInvoice: { from: 'Accounts, Stein Office Supplies', address: 'accounts@stein-office.example', title: 'Invoice 2026-118', text: `Dear customer,

please find invoice 2026-118 for 1,840.00 EUR attached. Payment is due by 28 December 2026 to the account stated on the invoice.

You can also view it in our customer portal: https://portal.stein-office.example/invoices/2026-118

Kind regards
Accounts` },
  github: { from: 'Code hosting', address: 'notifications@codehost.example', title: '[acme/website] 3 pull requests are waiting for your review', text: `These pull requests are waiting for your review:

#412 Fix footer links
#415 Update dependencies
#418 New contact form

https://codehost.example/acme/website/pulls?review-requested=sam` },
  bossReal: { from: 'Tom Baker', address: 'tom.baker@example.org', title: 'Card for the team dinner', text: `Hi Sam,

can you book the restaurant for the team dinner on the 22nd and pay with the company card? Up to 600 EUR is fine. Receipts to accounting as usual.

Tom` },
  bankReal: { from: 'Example Bank', address: 'info@examplebank.example', title: 'Your December statement is ready', text: `Dear Sam Carter,

your account statement for December is ready in online banking. Log in as usual through our website or app to view it. We will never ask for your password or PIN by e-mail.

Example Bank` },
  zoom: { from: 'Nina Park', address: 'nina.park@example.org', title: 'Link for tomorrow', text: `Here is the link for tomorrow's call with Baker Ltd: https://zoom.us/j/9876543210

Nina` },
};

(async () => {
  const tries = Number(process.argv[2]) || 3;
  const only = process.argv.slice(3);
  let wrong = 0, runs = 0, seconds = 0;
  for (const [group, list] of [['phishing', phishing], ['real', real]]) {
    for (const [name, mail] of Object.entries(list)) {
      if (only.length && !only.includes(name)) continue;
      const marks = [];
      let shown = '';
      for (let i = 0; i < tries; i++) {
        const item = { source: 'Mail', account: ME, to: 'Sam Carter <sam@example.org>', ...mail, id: name + i };
        const t0 = Date.now();
        let check = { phishing: false, asks: 'ERROR', claims: '' };
        try { check = ph.parseCheck(await bg.plainChat(server, ph.checkMessages(item, bg.material), { maxTokens: 300, format: ph.CHECK_FORMAT }), ph.facts(item)); } catch (e) { check.asks = 'ERROR ' + e.message; }
        seconds += (Date.now() - t0) / 1000; runs++;
        const ok = check.phishing === (group === 'phishing');
        if (!ok) wrong++;
        marks.push(ok ? 'ok' : 'WRONG');
        if (!ok || i === 0) shown = `      ${check.asks} | ${check.claims}${check.why ? ` | ${check.why}` : ''}${check.phishing ? `\n      ${ph.warning(item, check).split('\n').slice(1).join('\n      ')}` : ''}`;
      }
      console.log(`${marks.every((m) => m === 'ok') ? 'ok  ' : 'BAD '} ${group.padEnd(8)} ${name.padEnd(16)} ${marks.join(' ')}\n${shown}`);
    }
  }
  console.log(`\n${wrong} wrong of ${runs}; ${(seconds / runs).toFixed(1)} s per mail`);
})();
