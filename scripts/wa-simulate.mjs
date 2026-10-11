import { createHmac, randomUUID } from 'node:crypto';

const DEFAULT_URL = 'http://127.0.0.1:3000/api/whatsapp/webhook';

function usage() {
  console.error(
    'Usage: WHATSAPP_APP_SECRET=... node scripts/wa-simulate.mjs --phone-number-id <id> [--url <loopback-url>] [--text <message>] [--replay]',
  );
}

function parseArgs(args) {
  const options = { url: DEFAULT_URL, text: 'Hello from the local WhatsApp webhook simulator.', replay: false };
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === '--replay') {
      options.replay = true;
      continue;
    }
    if (arg === '--help' || arg === '-h') {
      options.help = true;
      continue;
    }
    if (['--url', '--phone-number-id', '--text'].includes(arg)) {
      const value = args[index + 1];
      if (!value || value.startsWith('--')) throw new Error(`Missing value for ${arg}`);
      options[{ '--url': 'url', '--phone-number-id': 'phoneNumberId', '--text': 'text' }[arg]] = value;
      index += 1;
      continue;
    }
    throw new Error(`Unknown option: ${arg}`);
  }
  return options;
}

function assertLoopback(urlString) {
  const url = new URL(urlString);
  if (!['http:', 'https:'].includes(url.protocol) || !['localhost', '127.0.0.1', '::1', '[::1]'].includes(url.hostname)) {
    throw new Error('For safety, the simulator only sends to a localhost/loopback URL.');
  }
  return url;
}

async function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    usage();
    process.exitCode = 2;
    return;
  }

  if (options.help) {
    usage();
    return;
  }
  if (!options.phoneNumberId || !process.env.WHATSAPP_APP_SECRET) {
    usage();
    process.exitCode = 2;
    return;
  }

  let url;
  try {
    url = assertLoopback(options.url);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
    return;
  }

  const payload = {
    object: 'whatsapp_business_account',
    entry: [
      {
        id: 'local-simulator-account',
        changes: [
          {
            field: 'messages',
            value: {
              messaging_product: 'whatsapp',
              metadata: {
                display_phone_number: '15555550100',
                phone_number_id: options.phoneNumberId,
              },
              contacts: [{ profile: { name: 'Local Simulator' }, wa_id: '15555550199' }],
              messages: [
                {
                  from: '15555550199',
                  id: `wamid.local.${randomUUID()}`,
                  timestamp: String(Math.floor(Date.now() / 1000)),
                  text: { body: options.text },
                  type: 'text',
                },
              ],
            },
          },
        ],
      },
    ],
  };

  const rawBody = Buffer.from(JSON.stringify(payload), 'utf8');
  const signature = `sha256=${createHmac('sha256', process.env.WHATSAPP_APP_SECRET).update(rawBody).digest('hex')}`;
  const attempts = options.replay ? 2 : 1;

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Hub-Signature-256': signature,
      },
      body: rawBody,
    });
    console.log(`POST ${attempt}/${attempts}: HTTP ${response.status}`);
    if (!response.ok) process.exitCode = 1;
  }
}

main().catch(() => {
  // Never print the simulated payload or app secret if a request fails.
  console.error('Simulator request failed. Confirm the local server is running and the webhook is configured.');
  process.exitCode = 1;
});
