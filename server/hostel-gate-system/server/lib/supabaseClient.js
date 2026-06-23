/**
 * server/lib/supabaseClient.js
 *
 * Initializes the Supabase client with the SERVICE ROLE key.
 *
 * ⚠️  SECURITY CRITICAL ⚠️
 * The service_role key bypasses ALL Row Level Security (RLS) policies.
 * It must NEVER be exposed to the browser / frontend.
 * This file is only imported by server-side Express.js routes.
 *
 * Required environment variables (set in server/.env):
 *   SUPABASE_URL              — e.g. https://abcdefgh.supabase.co
 *   SUPABASE_SERVICE_ROLE_KEY — starts with eyJhbGciOiJIUzI1NiIsInR5c...
 *
 * Find these in: Supabase Dashboard → Project → Settings → API
 */

const { createClient } = require("@supabase/supabase-js");

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl) {
  throw new Error(
    "[Supabase] Missing SUPABASE_URL environment variable.\n" +
    "Add it to your server/.env file."
  );
}

if (!supabaseServiceKey) {
  throw new Error(
    "[Supabase] Missing SUPABASE_SERVICE_ROLE_KEY environment variable.\n" +
    "Find it in: Supabase Dashboard → Project Settings → API → service_role"
  );
}

const supabase = createClient(supabaseUrl, supabaseServiceKey, {
  auth: {
    // Service role clients don't need session management
    autoRefreshToken: false,
    persistSession: false,
    detectSessionInUrl: false,
  },
  db: {
    // Ensures queries use the public schema by default
    schema: "public",
  },
  global: {
    headers: {
      // Tag requests so you can identify them in Supabase logs
      "x-application-name": "hostel-gate-server",
    },
  },
});

module.exports = supabase;
