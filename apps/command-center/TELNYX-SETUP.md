# Texting setup (Telnyx)

What happens on a call: the tracking number rings the owner's cell for 20 seconds. No answer, busy or declined: the
customer hears a short goodbye and gets one text. Owner's voicemail picks up: the customer can leave a message and
also gets the text.

## 1. Ask Telnyx first (free)

Telnyx's consent rules cover customers who text first, or who agree by form, text or voice. They do not mention
missed calls. Get an answer in writing before paying for review. Send this to Telnyx support:

> We forward calls for local contractors. When a caller is not answered, we want to send that caller one text from the
> number they just called: "Hi, this is [Business]. Sorry we missed your call! We'll call you back shortly. Reply STOP
> to opt out." No marketing. Will a 10DLC campaign be approved with the inbound call as the opt-in? If not, would a
> recorded prompt ("Press 1 to get a text from us") be approved, and which use case should we choose?

If they require "Press 1", the call flow needs a small change before step 5.

## 2. Create the account

1. Sign up at telnyx.com, verify the business and add a payment method.
2. Buy one local number that supports **voice and SMS**.

## 3. Connect calls

1. **Outbound Voice Profile**: create one, United States only. Set a daily spend limit.
2. **Voice API application**: create one, API version 2.
   - Webhook URL: `https://www.trademanfortress.site/api/webhook/missed-call`
   - Attach the Outbound Voice Profile. Without it, the owner's cell cannot be rung.
3. Assign the number to this application.

## 4. Connect texts

1. Create a **Messaging Profile**, United States only. Assign the number to it.
   Set its inbound webhook URL to `https://www.trademanfortress.site/api/webhook/missed-call`, so replies reach the lead list.
2. Keep Telnyx's STOP/HELP handling on. Set the HELP reply to include the support email.

## 5. Register with the carriers (Messaging > 10DLC)

**Brand**: legal company name and EIN exactly as on the IRS letter. A mismatch is the most common failure.

**Campaign** (adjust to the answer from step 1):

- Use case: Customer Care, or Low Volume Mixed
- Description: `Sends one text to a person who called the business and was not answered, letting them know the business will call back. No marketing.`
- How people opt in: `The customer calls the business phone number. If the call is not answered, the customer receives one text about that call, sent from the number they called. The program is described at https://www.trademanfortress.site/sms-policy. Message frequency varies. Message and data rates may apply. Reply STOP to opt out, HELP for help. Mobile information is not shared with third parties for marketing.`
- Sample: `Hi, this is [Business]. Sorry we missed your call! We'll call you back shortly. Reply STOP to opt out.`
- Privacy policy: `https://www.trademanfortress.site/privacy`
- Terms: `https://www.trademanfortress.site/terms`
- Links, phone numbers, age-gated content, lending: No

**Decide on the follow-up questions before you register.** The answers above describe one text per missed call. The
four-question conversation (shown at `/demo`) sends up to six and is off for every number. To use it, register these instead:

- Description: `Sends a text to a person who called the business and was not answered. If the person replies, asks up to four short questions (what they need, where, how soon, name and best time) so the business can call back prepared. At most six messages. No marketing.`
- How people opt in: the same, but replace "receives one text about that call" with "receives a text about that call and, if they reply, up to four short questions"
- Samples: the opening text, `Got it. What city or zip code is the job in?` and the closing text, copied from `/demo`

After approval, turn it on per client: `/admin` > Clients > **Ask follow-up questions**. Replies are saved to the lead either way.
Needs the `0002_text_replies.sql` migration (`npm run db:migrate`).

Then assign the number to the approved campaign.

**Each contractor needs their own brand, campaign and number.** One company's registration cannot cover texts sent in
another company's name.

## 6. Add the keys in Vercel

Project `tradefortress` > Settings > Environment Variables, Production only. Never put them in chat, email or GitHub.

- `TELNYX_API_KEY`
- `TELNYX_PUBLIC_KEY`

Redeploy. `/api/health` should then show `"messaging": true`. Adding the key also switches on the public demo-text endpoint (`/api/demo`),
so do this only after the campaign is approved.

## 7. Test with real phones

Add a test client in `/admin` with the tracking number and the cell it should ring. Call from a third phone:

- [ ] The cell rings and shows the caller's number
- [ ] Answer, talk, hang up: no text
- [ ] Let it ring out: goodbye message, one text, one lead in the CRM
- [ ] Decline the call: one text
- [ ] Cell switched off: voicemail answers, one text
- [ ] Reply STOP, call again and miss it: no text
- [ ] If the cell uses call screening, check it does not trigger a text while you are answering
