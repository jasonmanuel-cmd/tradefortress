# Texting setup (Twilio, the backup)

Works the same as `TELNYX-SETUP.md`: the tracking number rings the owner's cell for about 20 seconds, then a miss gets a
goodbye and one text. Use Telnyx or Twilio for each number, not both.

**The free trial cannot test this.** It blocks forwarding a call to a phone and sending our own text wording. A paid
account is needed even for the first test. Source: https://www.twilio.com/docs/usage/trials

## 1. Account

1. Upgrade the account (profile, address, card, starting balance). Leave auto-recharge off.
2. Buy one local number that supports **voice and SMS**.

## 2. Connect calls

Open the number's settings. Under Voice, "A call comes in":

- Webhook, HTTP **POST**: `https://www.trademanfortress.site/api/webhook/twilio`

Under Messaging, "A message comes in": the same address, also HTTP **POST**. This is how replies reach the lead list.
If the number is in a Messaging Service, set the service to **Defer to sender's webhook**.

Use the address exactly, including `www`. Nothing else needs a webhook.

## 3. Add the keys in Vercel

Project `tradefortress` > Settings > Environment Variables, Production only. Never put them in chat, email or GitHub.

- `TWILIO_ACCOUNT_SID`
- `TWILIO_AUTH_TOKEN` (the primary token; replacing it in Twilio means updating it here too)

Redeploy. `/api/health` should then show `"messaging": true`. That means the keys exist, not that texts are approved.

## 4. Register with the carriers (A2P 10DLC)

Use the brand and campaign answers in `TELNYX-SETUP.md`, step 5. Ask Twilio support the same consent question first.
Add the number to the campaign's Messaging Service, and keep Twilio's STOP handling on.

**Do not put a customer on the number before approval.** Twilio can accept a text and the carrier can still block it later.
The CRM would show it as sent. Check Twilio's message log for the real result.

**Each contractor needs their own brand, campaign and number.**

## 5. Test with real phones

Add a test client in `/admin` with the Twilio number and the cell it should ring. Calls can be tested before approval;
texts cannot. Run the checklist in `TELNYX-SETUP.md`, step 7, and also:

- [ ] Answer the cell: both people hear each other right away, with no pause for voicemail detection
- [ ] Hang up while it is still ringing: one lead
- [ ] Every text shows "Delivered" in Twilio's message log
