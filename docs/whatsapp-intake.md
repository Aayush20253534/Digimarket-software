# WhatsApp intake and source attribution

The existing HMAC-authenticated VGraple callback receives `message.received` (first and subsequent inbound messages), `message.sent` (outbound contacts for manual review), and `lead.created` (actual CTWA lead with an ad ID). Direct Cloud API receives referral evidence if configured. No extra Meta tokens or subscription are needed for the VGraple path.

- Meta verified: signed VGraple `ctwa_ad` lead with ad ID, or signed Meta referral with `source_type=ad`. A general greeting is not proof of paid attribution.
- Google probable: exact saved message-asset starter. Meta probable: exact new Meta starter. No source claim without evidence.
- Sales intent is independent of source. Clearly unrelated/opt-out/job/vendor messages do not create leads. Ambiguous messages remain available for review. Existing clients/leads keep their original source; India national and +91 formats are matched; deduplicated event receipts stop retries.
- Business-initiated WhatsApp conversations received as signed Message Sent events enter Cold Call · outbound / Requires Review (Team review; Cold Call is the default on approval) only when neither a CRM record nor an intake row exists. No outbound message body is stored or classified, the team handles the conversation, and outgoing echoes never overwrite an inbound row or reopen dismissed contacts. For messages sent through the WhatsApp Business app, confirm coexistence mirrors them in VGraple and that Message Sent is delivered; if it does not, ask VGraple about outbound echoes before relying on this path. Existing leads and historical data are unchanged. No outbound messages are sent by DigiSoftware. Test keywords, provider test events, groups, forwarded messages, and stale history are ignored.
- Verified Meta referrals with an ad ID and exact configured Meta starter matches are automatically added as unqualified Meta leads unless explicitly non-lead. Starter matches remain distinct from verified referral evidence; later signed referrals strengthen attribution without creating duplicates. Probable Google and other WhatsApp contacts remain review-only. Existing CRM contacts are excluded immediately and reconciled periodically. Dismissed conversations are permanently suppressed from intake and counts, including on subsequent messages; internal audit records are retained. This is not a qualified-lead measurement.
- Optional Groq assistant: set `WHATSAPP_GROQ_CLASSIFICATION=true` only after reviewing the data-processing policy and quota, with configured `GROQ_API_KEY`. It receives a short redacted excerpt of ambiguous non-sensitive messages, never phone metadata or history, and contributes an intent suggestion only. It cannot attribute or auto-create leads. Missing credentials, timeout and quota errors fall back to review. No paid-provider fallback.

## Setup and verification

VGraple → Settings → Webhooks: keep the existing URL and signing secret; select Message Received, Message Sent, and Lead Created. In the Meta ad-start welcome flow, add Create/update lead → Default → Intake → End, leaving existing-only unchecked, and clear temporary test keyword. Use a separate synthetic test environment; do not redeliver historical events into the live CRM. The backend accepts signed webhooks only. Test a genuine incoming ad enquiry and ordinary messages before enabling automatic intake. Previously recorded eligible pending rows are reconciled automatically without changing existing CRM entries.

## Optional Groq triage for unknown inbound WhatsApp

The first release is disabled by default. Existing ad ingestion is unaffected. Set both `WHATSAPP_TRIAGE_ENABLED=true` and a new random 32+ character `VGRAPLE_TRIAGE_SECRET` on the Render **API** service (never Vercel/browser). The existing `GROQ_API_KEY` must be valid. Store the same secret privately in the VGraple flow's Set Variable node; do not use the existing webhook signing secret. Do not paste it into customer-facing messages or URLs.

### VGraple draft flow

Create a separate Keyword / Inbound Message flow named **AW – Unknown WhatsApp Triage**, with no keywords (catch-all; existing Meta keyword flow retains priority). Do not activate until callback and the branch logic are checked.

1. Set Variable: `triage_phone` = `{{phone}}`.
2. Set Variable: `triage_secret` = the private shared secret.
3. API Call: POST `https://digimarket-software.onrender.com/api/v1/integrations/vgraple/triage`, variable `triage_decision`. VGraple supplies the flow variables and `__last_user_msg` automatically.
4. Chain Condition nodes on `var.triage_decision` equals the exact codes below. True -> fixed Send Message or Human Handoff -> End. False -> next Condition. On the last false -> End. Never send `{{triage_decision}}` directly; unexpected values/errors must be silent.
5. End after each question, so the next inbound message triggers a fresh decision, not a timed follow-up. No proactive reminders. Native free-form sends obey the 24-hour service window and opt-out checks. If a team member takes a conversation, pause automation there.

| Exact decision | Fixed response or action |
|---|---|
| ASK_INTENT_EN | Hi! I'm AmplifyWorld's virtual assistant. Are you enquiring about our services, a job, or something else? |
| ASK_INTENT_HI | Namaste! Main AmplifyWorld ka virtual assistant hoon. Aap business services, job, ya kisi aur cheez ke liye contact kar rahe hain? |
| ASK_DETAIL_EN | Could you briefly tell me what you need help with, so I can guide you to the right team? |
| ASK_DETAIL_HI | Aapko kis cheez mein help chahiye? Thoda detail mein batayein, taaki main sahi team se connect karwa sakun. |
| ASK_SOURCE_EN | Thanks! One quick question: did you find AmplifyWorld through a Facebook/Instagram ad, a Google ad, a referral, or somewhere else? |
| ASK_SOURCE_HI | Thank you! Ek chhota sa sawaal: aapko AmplifyWorld ke baare mein Facebook/Instagram ad, Google ad, referral, ya kahin aur se pata chala? |
| HANDOFF | Human Handoff: Thanks. I'll leave this with our team for a personal response. |
| SILENT or anything else | End; no reply. |

The endpoint only accepts a fresh phone/text fingerprint previously recorded by a signed inbound webhook for this organisation. It consumes each signed event once, uses limited redacted text with a deterministic classifier and Groq structured output, and claims the next action under the phone lock. It does not call a WhatsApp sending API. A clear buyer is immediately added to CRM; source is asked once if unknown, and self-reported origins are separately recorded without inventing an ad ID. A clear job applicant/opt-out is dismissed without replying (no attachment content is fetched or sent to Groq). Unclear contacts receive at most three intent/detail questions; remaining cases hand off. Previously dismissed, existing and accepted contacts are silent except a single pending source response for a bot-created Other WhatsApp lead. Existing Meta flow, paid attribution and deduplication remain unchanged.

Before activation, test distinct inbound cases using your authorized own test number in a test environment: greeting, explicit purchase request, source response, direct job application, unrelated attachment, existing CRM contact, signed Meta referral, duplicated webhook, invalid secret, provider failure. Do not backfill historical unknown chats with unsolicited messages. A draft flow is silent; avoid automatically sending anything until the flow is correctly wired and reviewed.
