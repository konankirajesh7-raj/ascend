import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import test from 'node:test';
import { createWhatsAppWebhookHandlers } from '@/lib/whatsapp/webhook';
import {
  createWhatsAppApplicationProcessor,
  isClearWhatsAppHumanRequest,
  isClearWhatsAppOptOut,
  isExplicitAccountDisconnect,
  normalizeWhatsAppApplicationEvents,
  processWhatsAppApplicationEvents,
} from '@/lib/whatsapp/processor';

const webhookEvent = (field, value) => ({ object: 'whatsapp_business_account', entry_id: 'waba-1', field, phone_number_id: 'phone-1', value: { metadata: { phone_number_id: 'phone-1' }, ...value } });

function ports(overrides = {}) {
  const calls = { inbound: 0, status: [], contacts: [], echoes: [], contexts: 0, drafts: 0, outbound: 0 };
  const number = { id: 'number-1', user_id: 'user-1', phone_number_id: 'phone-1', encrypted_business_token: 'encrypted', status: 'connected', api_messages_sent_month: 0, api_messages_month_start: '2026-10-01', default_mode: 'ai', persona: {}, share_free_busy: false, share_class_task_names: false, human_takeover_minutes: 120, assistant_signature: '' };
  const contact = { id: 'contact-1', user_id: 'user-1', wa_number_id: 'number-1', wa_id: '15555550199', name: null, auto_reply: false, mode: 'ai', human_until: null, language: 'en', opted_out: false, last_inbound_at: null, running_summary: null, summary_expires_at: null, trusted_for_notices: false };
  return {
    calls,
    ports: {
      async recordInbound() { calls.inbound += 1; return overrides.duplicate !== true; },
      async updateStatus(event) { calls.status.push(event); },
      async syncContact(event) { calls.contacts.push(event); },
      async recordPhoneEcho(event, until) { calls.echoes.push({ event, until }); },
      async loadNumber() { if (overrides.numberError) throw new Error('post-persistence route failure'); return number; },
      async loadContact() { return overrides.contact ?? contact; },
      async loadSafetySnapshot() { return { global_kill_switch: false, contact_api_messages_today: 0, last_api_outbound_at: null }; },
      async loadAgentContext() { calls.contexts += 1; throw new Error('should remain unselected'); },
      async resolveAccessToken() { return 'not-used'; },
      async saveDraft() { calls.drafts += 1; },
      async recordOutbound() { calls.outbound += 1; },
      now: () => new Date('2026-10-11T10:00:00.000Z'),
    },
  };
}

test('normalizes contacts, inbound content, statuses and Coexistence echoes', () => {
  const normalized = normalizeWhatsAppApplicationEvents(webhookEvent('messages', {
    contacts: [{ wa_id: '15555550199', profile: { name: 'Sam' } }],
    messages: [{ id: 'wamid.in', from: '15555550199', timestamp: '1791712800', type: 'text', text: { body: 'hello' } }],
    statuses: [{ id: 'wamid.out', status: 'failed', timestamp: '1791712801', errors: [{ code: 131047, title: 'untrusted payload' }] }],
  }));
  assert.deepEqual(normalized.map((event) => event.kind), ['contact', 'inbound', 'status']);
  assert.equal(normalized[0].displayName, 'Sam');
  assert.equal(normalized[1].text, 'hello');
  assert.equal(normalized[2].errorCode, 131047);
  const echo = normalizeWhatsAppApplicationEvents(webhookEvent('smb_message_echoes', { messages: [{ id: 'wamid.echo', to: '15555550199', timestamp: '1791712800', type: 'text', text: { body: 'sent on phone' } }] }));
  assert.equal(echo[0].kind, 'contact');
  assert.equal(echo[1].kind, 'echo');
  assert.equal(echo[1].contactWaId, '15555550199');
});

test('wamid duplicate is persisted once and does not reach context or send', async () => {
  const mock = ports({ duplicate: true });
  const event = normalizeWhatsAppApplicationEvents(webhookEvent('messages', { messages: [{ id: 'wamid.dup', from: '15555550199', type: 'text', text: { body: 'hello' } }] }));
  await processWhatsAppApplicationEvents(event, mock.ports);
  assert.equal(mock.calls.inbound, 1);
  assert.equal(mock.calls.contexts, 0);
  assert.equal(mock.calls.outbound, 0);
});

test('phone echo activates human takeover through the safety router', async () => {
  const mock = ports();
  const events = normalizeWhatsAppApplicationEvents(webhookEvent('smb_message_echoes', { messages: [{ id: 'wamid.echo', to: '15555550199', timestamp: '1791712800', type: 'text', text: { body: 'handled by owner' } }] }));
  await processWhatsAppApplicationEvents(events, mock.ports);
  assert.equal(mock.calls.echoes.length, 1);
  assert.equal(mock.calls.echoes[0].until, '2026-10-11T12:00:00.000Z');
});

test('new or unselected contacts are stored but never sent a reply', async () => {
  const mock = ports();
  const events = normalizeWhatsAppApplicationEvents(webhookEvent('messages', { messages: [{ id: 'wamid.new', from: '15555550199', type: 'text', text: { body: 'hello' } }] }));
  await processWhatsAppApplicationEvents(events, mock.ports);
  assert.equal(mock.calls.inbound, 1);
  assert.equal(mock.calls.contexts, 0);
  assert.equal(mock.calls.outbound, 0);
});

test('status update is routed with provider error reduced to numeric code', async () => {
  const mock = ports();
  const events = normalizeWhatsAppApplicationEvents(webhookEvent('messages', { statuses: [{ id: 'wamid.out', status: 'failed', timestamp: '1791712800', errors: [{ code: 131047, message: 'private provider details' }] }] }));
  await processWhatsAppApplicationEvents(events, mock.ports);
  assert.equal(mock.calls.status[0].errorCode, 131047);
  assert.equal(JSON.stringify(mock.calls.status).includes('private provider details'), false);
});

test('media preparation failure keeps the inbound message and does not opt in the contact', async () => {
  const mock = ports();
  const events = normalizeWhatsAppApplicationEvents(webhookEvent('messages', { messages: [{ id: 'wamid.audio', from: '15555550199', timestamp: '1791712800', type: 'audio', audio: { id: 'media-1' } }] }));
  await processWhatsAppApplicationEvents(events, mock.ports, async () => { throw new Error('media provider failure'); });
  assert.equal(mock.calls.inbound, 1);
  assert.equal(mock.calls.contexts, 0);
  assert.equal(mock.calls.outbound, 0);
});

test('clear human and opt-out commands are narrow across supported languages', async () => {
  assert.equal(isClearWhatsAppHumanRequest('Please connect me to a human'), true);
  assert.equal(isClearWhatsAppHumanRequest('మనిషితో మాట్లాడాలి'), true);
  assert.equal(isClearWhatsAppHumanRequest('मुझे इंसान से बात करनी है'), true);
  assert.equal(isClearWhatsAppHumanRequest('I need help with my assignment'), false);
  assert.equal(isClearWhatsAppOptOut('STOP!'), true);
  assert.equal(isClearWhatsAppOptOut('UNSUBSCRIBE'), true);
  assert.equal(isClearWhatsAppOptOut('ఆపండి'), true);
  assert.equal(isClearWhatsAppOptOut('रोकें'), true);
  assert.equal(isClearWhatsAppOptOut('please stop by later'), false);

  const mock = ports();
  const event = { kind: 'inbound', phoneNumberId: 'phone-1', messageId: 'wamid.human', from: '15555550199', occurredAt: '2026-10-11T09:00:00.000Z', messageType: 'text', text: 'talk to a person' };
  const controlCalls = [];
  await processWhatsAppApplicationEvents([event], mock.ports, async (value) => value, async (_value, action, phase) => controlCalls.push([action, phase]));
  assert.deepEqual(controlCalls, [['human_request', 'before'], ['human_request', 'after']]);
  assert.equal(mock.calls.inbound, 1);
  assert.equal(mock.calls.outbound, 0);
});

test('human-request notification phase still runs when routing throws after inbound persistence', async () => {
  const mock = ports({ numberError: true });
  const event = { kind: 'inbound', phoneNumberId: 'phone-1', messageId: 'wamid.human-error', from: '15555550199', occurredAt: '2026-10-11T09:00:00.000Z', messageType: 'text', text: 'talk to a person' };
  const phases = [];
  await assert.rejects(processWhatsAppApplicationEvents([event], mock.ports, async (value) => value, async (_value, _action, phase) => phases.push(phase)));
  assert.equal(mock.calls.inbound, 1);
  assert.deepEqual(phases, ['before', 'after']);
});

test('rejects group/non-phone ids and uses a past timestamp sentinel', () => {
  const normalized = normalizeWhatsAppApplicationEvents(webhookEvent('messages', {
    contacts: [{ wa_id: '123@g.us', profile: { name: 'Group' } }],
    messages: [
      { id: 'wamid.group', from: '123@g.us', timestamp: 'not-a-timestamp', type: 'text', text: { body: 'hi' } },
      { id: 'wamid.phone', from: '+15555550199', timestamp: 'invalid', type: 'text', text: { body: 'hi' } },
    ],
  }));
  assert.equal(normalized.filter((event) => event.kind === 'contact').length, 0);
  const inbound = normalized.find((event) => event.kind === 'inbound');
  assert.equal(inbound.from, '15555550199');
  assert.equal(inbound.occurredAt, '1970-01-01T00:00:00.000Z');
  assert.equal(isExplicitAccountDisconnect({ event: 'PARTNER_REMOVED' }), true);
  assert.equal(isExplicitAccountDisconnect({ event: 'ACCOUNT_DELETED' }), true);
  assert.equal(isExplicitAccountDisconnect({ event: 'VERIFICATION_APPROVED' }), false);
});

test('resolves WABA fallback IDs for contact sync and direct-only history', async () => {
  const number = { id: 'number-1', user_id: 'user-1', waba_id: 'waba-1', phone_number_id: 'phone-1', display_phone_number: '+15555550000', default_mode: 'ai' };
  const queries = [];
  const writes = [];
  let contactInserted = false;
  const db = {
    from(table) {
      const filters = [];
      const query = {
        select(columns) { query.columns = columns; return query; },
        eq(column, value) { filters.push([column, value]); return query; },
        limit() { return query; },
        async maybeSingle() {
          queries.push({ table, filters: [...filters] });
          if (table === 'wa_numbers') return { data: number, error: null };
          if (table === 'wa_contacts' && query.columns === 'id') return { data: contactInserted ? { id: 'contact-1' } : null, error: null };
          if (table === 'wa_contacts') return { data: contactInserted ? { id: 'contact-1', ...writes.at(-1) } : null, error: null };
          return { data: null, error: null };
        },
        async upsert(row) { writes.push(row); if (table === 'wa_contacts') contactInserted = true; return { error: null }; },
        update() { return query; },
      };
      return query;
    },
  };
  const processor = createWhatsAppApplicationProcessor(db);
  await processor({ object: 'whatsapp_business_account', entry_id: 'waba-1', field: 'smb_app_state_sync', phone_number_id: 'waba:waba-1', value: { state_sync: [{ type: 'contact', contact: { wa_id: '15555550199', full_name: 'Sam' } }] } });
  assert.ok(queries.some(({ table, filters }) => table === 'wa_numbers' && filters.some(([column, value]) => column === 'waba_id' && value === 'waba-1')));
  assert.equal(writes[0].mode, 'ai');
  assert.equal(writes[0].auto_reply, undefined);
  assert.equal(writes[0].opted_out, undefined);

  await processor({ object: 'whatsapp_business_account', entry_id: 'waba-1', field: 'history', phone_number_id: 'waba:waba-1', value: { history: [{ messages: [
    { id: 'wamid.direct', from: '15555550000', to: '15555550199', type: 'text', timestamp: '1791712800', text: { body: 'direct message' } },
    { id: 'wamid.group', from: '15555550000', to: '123@g.us', type: 'text', timestamp: '1791712800', text: { body: 'group message' } },
  ] }] } });
  assert.ok(queries.some(({ table, filters }) => table === 'wa_numbers' && filters.some(([column, value]) => column === 'waba_id' && value === 'waba-1')));
  assert.ok(writes.some((row) => row.wamid === 'wamid.direct'));
  assert.equal(writes.some((row) => row.wamid === 'wamid.group'), false);
});

test('signed event for an unmapped phone is acknowledged and discarded', async () => {
  let inserted = 0;
  let scheduled = 0;
  const handlers = createWhatsAppWebhookHandlers({
    appSecret: 'secret',
    verifyToken: 'verify',
    getRepository: () => ({
      async resolvePhoneNumber() { return null; },
      async insertEvent() { inserted += 1; },
      async getEvent() { return null; },
      async markProcessing() { return false; },
      async markProcessed() {},
      async markFailed() {},
    }),
    schedule() { scheduled += 1; },
  });
  const body = JSON.stringify({ object: 'whatsapp_business_account', entry: [{ id: 'waba', changes: [{ field: 'messages', value: { metadata: { phone_number_id: 'disconnected-number' }, messages: [] } }] }] });
  const signature = createHmac('sha256', 'secret').update(body).digest('hex');
  const response = await handlers.POST(new Request('https://example.test/webhook', { method: 'POST', headers: { 'x-hub-signature-256': `sha256=${signature}` }, body }));
  assert.equal(response.status, 200);
  assert.equal(inserted, 0);
  assert.equal(scheduled, 0);
});
