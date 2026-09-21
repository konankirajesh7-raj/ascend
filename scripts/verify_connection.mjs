import { createClient } from '@supabase/supabase-js';
import * as fs from 'fs';
import * as path from 'path';

// Parse .env.local manually
const envPath = path.resolve(process.cwd(), '.env.local');
const envContent = fs.readFileSync(envPath, 'utf-8');
const env = {};
for (const line of envContent.split('\n')) {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith('#')) continue;
  const idx = trimmed.indexOf('=');
  if (idx !== -1) {
    const key = trimmed.slice(0, idx).trim();
    const val = trimmed.slice(idx + 1).trim();
    env[key] = val;
  }
}

const url = env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY;

console.log('--- SUPABASE CONNECTION & SCHEMA VERIFICATION ---');
console.log('Project URL:', url);
console.log('Anon Key Prefix:', anonKey?.slice(0, 15) + '...');
console.log('Service Role Key Prefix:', serviceKey?.slice(0, 15) + '...');

const supabaseAdmin = createClient(url, serviceKey);
const supabaseAnon = createClient(url, anonKey);

const requiredTables = [
  'profiles',
  'goals',
  'milestones',
  'tasks',
  'chat_sessions',
  'chat_messages',
  'user_analytics',
  'system_audits',
  'app_notifications',
  'notification_preferences',
  'push_subscriptions'
];

async function verify() {
  console.log('\nTesting connection to remote Supabase database:');
  let allSuccess = true;

  for (const table of requiredTables) {
    const { data, error } = await supabaseAdmin.from(table).select('*').limit(1);
    if (error) {
      console.error(`❌ Table ${table.padEnd(26)}: FAILED (${error.message})`);
      allSuccess = false;
    } else {
      console.log(`✅ Table ${table.padEnd(26)}: OK (HTTP 200, rows accessible)`);
    }
  }

  // Check badges table and count
  const { data: badges, error: badgeErr } = await supabaseAnon.from('badges').select('id, name, rarity');
  if (badgeErr) {
    console.error('❌ Table badges (public read): FAILED', badgeErr.message);
    allSuccess = false;
  } else {
    console.log(`✅ Table badges (anon key)   : OK (Found ${badges.length} seeded badges)`);
  }

  if (allSuccess) {
    console.log('\n========================================');
    console.log('SUCCESS: Supabase is 100% connected, active, and synced!');
    console.log('========================================');
  } else {
    console.error('\nVerification failed.');
    process.exit(1);
  }
}

verify().catch((err) => {
  console.error('Fatal execution error:', err);
  process.exit(1);
});
