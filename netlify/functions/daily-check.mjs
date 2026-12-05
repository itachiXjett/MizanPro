// Scheduled: every morning at 08:00 (Morocco, UTC+1 -> 07:00 UTC), run the agent's daily check for every business.
import { runAgent } from '../../agent/loop.js';
import { BUSINESSES } from '../../agent/state.js';

export default async () => {
  for (const businessId of BUSINESSES) {
    try {
      await runAgent({ businessId, trigger: { type: 'daily_check' } });
    } catch {
      // keep going for the other businesses
    }
  }
  return new Response('ok');
};

export const config = { schedule: '0 7 * * *' };
