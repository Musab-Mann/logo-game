/** Tell every connected screen of a game to refresh now (Supabase Realtime "Broadcast", sent server-side).
 *  Purely an accelerator: screens also poll and self-schedule from the server timeline, so a failure here is harmless. */
export async function broadcastRefresh(code: string) {
  if (process.env.DB_DRIVER === 'memory') return;
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return;
  try {
    await fetch(`${url}/realtime/v1/api/broadcast`, {
      method: 'POST',
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [{ topic: `game-${code}`, event: 'refresh', payload: {}, private: false }] }),
      signal: AbortSignal.timeout(1500),
    });
  } catch { /* ignore */ }
}
