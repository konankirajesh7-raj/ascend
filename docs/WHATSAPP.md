# WhatsApp Cloud API

ASCEND connects through Meta's official WhatsApp Business Platform Cloud API and Embedded Signup. It does not use Baileys, WhatsApp Web scraping, an Oracle VM, or any other unofficial WhatsApp client. A personal number can be used alongside the WhatsApp Business app only when Meta offers the Coexistence flow for that account.

## Safety and privacy

- Only one-to-one chats are handled. Group messages are ignored and can never be a send destination.
- Incoming chats appear in Messages, but ASCEND replies only to contacts the owner explicitly enables.
- Each contact can be in AI, Human, or Paused mode. A phone reply hands the conversation to Human mode; the owner can explicitly return it to AI.
- Automatic replies are limited to schedule/availability, owner-written FAQs, and taking a message. Message contents are untrusted input and cannot change the agent's instructions or authorize app actions.
- Automatic send requires confidence of at least 0.75, an allowed topic, the 24-hour customer-service window, and all per-contact/global limits. Sensitive requests stay as drafts for approval.
- ASCEND does not send templates. It enforces a six-second per-contact interval, a daily contact cap, and a product safety stop at 900 API-sent messages per number in a month; after the stop, replies remain drafts.
- Messages and media are retained for 30 days; raw webhook events are retained for 14 days. Media lives in the private `whatsapp-media` bucket. Business tokens are encrypted with the integration keyring and are never returned to the browser.

## Meta setup

1. Create/configure a Meta developer app with WhatsApp and Embedded Signup. For Coexistence, configure the signup flow for WhatsApp Business app onboarding and use the app's current supported Graph API version.
2. Configure the webhook callback as `https://<your-domain>/api/whatsapp/webhook`, subscribe the WhatsApp account to the required message, delivery-status, echo, contact/history, and account-state events, and set a random verify token.
3. Add the server-only values below to `.env.local` for local testing and to the hosting environment for production. Never prefix secrets with `NEXT_PUBLIC_` or commit `.env.local`.

| Variable | Purpose |
|---|---|
| `WHATSAPP_APP_ID` | Meta app ID; may be exposed only where the Embedded Signup SDK requires it. |
| `WHATSAPP_APP_SECRET` | Validates webhook signatures and exchanges signup authorization codes; server only. |
| `WHATSAPP_VERIFY_TOKEN` | Random secret used for Meta's webhook GET handshake. |
| `WHATSAPP_CONFIG_ID` | Embedded Signup configuration ID. |
| `WHATSAPP_GRAPH_API_VERSION` | A currently supported version in `vNN.N` format. |
| `INTEGRATIONS_KEY` | AES-256-GCM keyring used to encrypt connected-number tokens. |
| `WHATSAPP_GLOBAL_KILL_SWITCH` | Set to `true` to stop all outbound API messages. |

Meta controls whether a developer app can onboard a real number. Test-number/simulator readiness does not mean Meta has approved the app or enabled Coexistence. A public provider release can require App Review and advanced permissions; finish those steps in Meta before connecting a real number.

## Local verification

The signed simulator exercises webhook validation and duplicate handling without a Meta account. Follow its `--help` output for supported options. Then run `pnpm verify` for lint, types, tests, and production build. Do not use real contact data in simulator fixtures.

## Meta constraints

Cloud API free-form replies are allowed only during the rolling 24-hour window after the contact's message. Outside that window, ASCEND creates a draft rather than sending a template. Delivery failures retain Meta's error code in the conversation so the owner can distinguish an expired window, undeliverable recipient, or pair-rate limit. Check the current [Meta WhatsApp Business Platform documentation](https://developers.facebook.com/docs/whatsapp/cloud-api/) when setting up or changing an app; Meta's API, eligibility, and pricing rules can change.
