# WhatsApp intake and source attribution

The existing HMAC-authenticated VGraple callback receives `message.received` (first and subsequent inbound messages) and `lead.created` (actual CTWA lead with an ad ID). Direct Cloud API receives referral evidence if configured. No extra Meta tokens or subscription are needed for the VGraple path.

- Meta verified: signed VGraple `ctwa_ad` lead with ad ID, or signed Meta referral with `source_type=ad`. A general greeting is not proof of paid attribution.
- Google probable: exact saved message-asset starter. Meta probable: exact new Meta starter. No source claim without evidence.
- Sales intent is independent of source. Clearly unrelated/opt-out/job/vendor messages do not create leads. Ambiguous messages remain available for review. Existing clients/leads keep their original source; India national and +91 formats are matched; deduplicated event receipts stop retries.
- Existing leads and historical data are unchanged. No outbound messages are sent by DigiSoftware. Test keywords, provider test events, groups, forwarded messages, and stale history are ignored.
- Verified Meta referrals with a signed provider event and ad ID are automatically added as unqualified leads unless explicitly non-lead; probable Google and other WhatsApp contacts remain review-only. Existing CRM contacts are deduplicated and excluded from new intake metrics. Startup and periodic reconciliation process previously pending verified referrals and existing contacts. Dismissed conversations may reopen on new enquiries or after 24 hours of inactivity, without inheriting stale attribution. This is not a qualified-lead measurement.
- Optional Groq assistant: set `WHATSAPP_GROQ_CLASSIFICATION=true` only after reviewing the data-processing policy and quota, with configured `GROQ_API_KEY`. It receives a short redacted excerpt of ambiguous non-sensitive messages, never phone metadata or history, and contributes an intent suggestion only. It cannot attribute or auto-create leads. Missing credentials, timeout and quota errors fall back to review. No paid-provider fallback.

## Setup and verification

VGraple → Settings → Webhooks: keep the existing URL and signing secret; select Message Received and Lead Created. In the Meta ad-start welcome flow, add Create/update lead → Default → Intake → End, leaving existing-only unchecked, and clear temporary test keyword. Use a separate synthetic test environment; do not redeliver historical events into the live CRM. The backend accepts signed webhooks only. Test a genuine incoming ad enquiry and ordinary messages before enabling automatic intake. No live data migration/backfill is performed, only two new RLS-enabled tables via Prisma migration.
