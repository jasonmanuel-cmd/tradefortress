# SignalWire: missed-call text-back and AI reception

SignalWire is an alternative to Telnyx/Twilio, not a replacement for their existing webhook routes. Use it for a phone number that should support both automated missed-call SMS and optional AI phone reception. Telnyx and Twilio continue to work as before; AI modes apply only to numbers whose calling handler points at SignalWire.

## 1. Configure the application

From `apps/command-center`, apply migrations and set the following server-side environment variables (see `.env.example`):

```bash
npm run db:migrate
```

| Variable | Purpose |
| --- | --- |
| `SIGNALWIRE_SIGNING_KEY` | The project's signing key, used to verify calling, AI, and messaging webhooks. This is not the API token. Required. |
| `SIGNALWIRE_PROJECT_ID` | The project ID, also used for SMS API authentication. |
| `SIGNALWIRE_SPACE_URL` | Your HTTPS SignalWire Space hostname, e.g. `your-space.signalwire.com`. |
| `SIGNALWIRE_API_TOKEN` | API token with Messaging permission. Required for outbound SMS, not for signature verification. |
| `SIGNALWIRE_WEBHOOK_ORIGIN` | Public HTTPS origin. Set it to `https://www.trademanfortress.site`. If unset it falls back to `NEXT_PUBLIC_APP_URL`, then to that address; if it does not match the host SignalWire calls, every webhook is rejected. Use the exact public host configured in SignalWire. Do not include a path or trailing slash. |
| `SIGNALWIRE_AI_MODEL` | Optional; defaults to `gpt-4o-mini`. |
| `SIGNALWIRE_AI_VOICE` | Optional; defaults to `elevenlabs.rachel`, with `openai.alloy` as fallback. |

Never put these values in a `NEXT_PUBLIC_` variable or commit them. The route reconstructs signatures from the configured origin and request path/query, not forwarded host headers. It prefers SHA-256 and accepts SHA-1 only when SHA-256 is absent.

## 2. Configure the number in SignalWire

1. Buy or port a US number with calling and messaging enabled. For US 10DLC, complete brand/campaign registration and assign the number; toll-free numbers require verification. The free trial has messaging restrictions.
2. Set the number's **calling SWML handler** to an external HTTPS URL: `https://<your-public-host>/api/webhook/signalwire` (POST).
3. Set the number's **messaging SWML handler** to the same URL (POST). The handler distinguishes inbound calls from inbound messages. It handles STOP/START/HELP and saves every other text to the caller's lead. With follow-up questions turned on for the number (Admin), it asks the same four fixed questions as Telnyx and Twilio. No AI writes texts.
4. Provision the tracking number and owner forwarding number in Trade Fortress admin. Both must be different US numbers. Existing Telnyx/Twilio numbers can stay on their current webhooks.

## 3. Choose call handling

In Admin or CRM Settings, select a mode. Existing numbers default to `off`.

| Mode | Behavior |
| --- | --- |
| `off` | Ring the owner for 20 seconds. If unavailable, play the fixed goodbye and send one missed-call text when eligible. |
| `after_miss` | Ring the owner first. If unavailable, start the AI receptionist, collect job/area/timing/contact, and send one missed-call text when eligible. Recommended default for tradespeople. |
| `first` | AI answers first, can transfer when the caller asks for a person, and records structured CRM details. If no person is reached, one text is sent when the AI call ends (it thanks the caller, and does not say the call was missed) or when the transfer fails. |

The owner receives a private B-leg prompt: press `1` to accept. A voicemail or a pickup without confirmation is not treated as a human answer. The owner can decline or ignore it; the caller then gets AI fallback (when enabled) or the fixed goodbye. The confirmation and branch are based on SignalWire's documented `connect.confirm`, `prompt`, and `switch` behavior; confirm end-to-end voicemail behavior on real phones before customer rollout.

The AI identifies itself as automated, collects useful facts, can save a callback request, and never quotes prices, books appointments, takes payment, or claims a text was sent. It stores only structured fields and a short summary in the CRM; it does not request call recording or store full transcripts. The AI failure path plays the fixed goodbye and records a missed call. AI is not emergency dispatch; it tells callers to call 911 for immediate danger.

## 4. SMS safeguards

- One lead and one SMS attempt per SignalWire call, using the call ID as an idempotency key.
- A repeat caller to the same business is suppressed for 12 hours after a sent or in-flight text.
- The application also stops at four missed-call texts per 30 days per business/number.
- SignalWire does not manage opt-outs. STOP/STOPALL/STOP ALL/UNSUBSCRIBE/CANCEL/END/QUIT/REVOKE/OPT OUT suppress future automatic texts for that business and number. START/UNSTOP opts back in; HELP/INFO returns support information. Standard opt-out confirmations are sent in response to the keyword.
- The SMS status in the CRM means the API accepted the send, not that the handset delivered it. Failed sends are recorded and not automatically retried, to avoid duplicate texts after an ambiguous network failure. A send cut off by a server crash can be claimed again after two minutes if another event for that call arrives, and no longer blocks the next call's text.
- Texts are sent after the call has been answered with instructions, so a slow send never leaves the caller in silence.
- Automatic SMS goes only to a valid US caller ID from the original call. A manually supplied callback number is stored for the owner, not automatically texted.

## 5. Test before rollout

Use a test tenant and a number you control. Verify:

- Owner presses `1`: caller connects, no missed-call text, and the call is not marked missed.
- Owner does not answer, is busy, or voicemail answers: caller gets fallback and one text; duplicate/retried events do not send another.
- AI after miss: job, city/ZIP, timing, callback request, and summary appear in the CRM.
- AI first: transfer when requested; if unavailable, AI resumes without offering a second transfer and one text is sent.
- STOP suppresses future texts; START restores them; HELP responds; ordinary inbound texts appear on the lead and do not trigger AI.
- SignalWire's free trial only texts your verified phone and does not run the messaging handler, so STOP/START/HELP need a paid, registered number.
- Invalid/missing signatures return 401; wrong project/call IDs are rejected; account suspension suppresses AI and SMS but still permits owner forwarding.
- Check `/api/health` for `signalwire_voice` and `signalwire_messaging`; these report configuration only, not live call or SMS success.

Provider references: [voice](https://signalwire.com/docs/platform/voice), [SWML AI](https://signalwire.com/docs/swml/reference/calling/ai), [connect/confirmation](https://signalwire.com/docs/swml/reference/calling/connect), [webhook signatures](https://signalwire.com/docs/swml/guides/webhook-security), and [messaging/registration](https://signalwire.com/docs/platform/messaging/send-and-receive-messages).
