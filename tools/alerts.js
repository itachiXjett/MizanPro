// Proactive alerts: what MizanPro says before the owner asks.
// Returns structured alerts (type + data). Wording comes from i18n templates, not the LLM.
import { r2, addDays, daysBetween, EVENTS, ym, addMonths, monthStart, monthEnd } from './lib.js';
import { inRange, balanceAt, summarize } from './kpi.js';
import { forecastCash } from './forecast.js';
import { computeScore } from './score.js';

export function detectAlerts(acct, { as_of }) {
  const alerts = [];
  const end = addDays(as_of, -1);

  // 1. Overdraft right now
  const bal = balanceAt(acct, end);
  if (bal < 0) alerts.push({ type: 'overdraft_now', severity: 'high', data: { balance: bal } });

  // 2. Projected shortfall in the next 30 days
  const fc = forecastCash(acct, { as_of, days: 30 });
  if (fc.shortfall) {
    alerts.push({
      type: 'cash_shortfall',
      severity: 'high',
      data: {
        date: fc.shortfall.first_date,
        days_away: daysBetween(as_of, fc.shortfall.first_date),
        projected_balance: fc.shortfall.projected_balance,
        likely_trigger: fc.shortfall.likely_trigger,
      },
    });
  } else if (fc.projected_min.balance < 0.25 * Math.abs(fc.start_balance) && fc.projected_min.balance < 3000) {
    alerts.push({ type: 'low_cash_ahead', severity: 'medium', data: fc.projected_min });
  }

  // 3. Possible duplicate payment: same counterparty and amount within 3 days, in the last 30 days
  const recent = inRange(acct.txs, addDays(as_of, -30), end).filter((t) => t.amount < 0 && Math.abs(t.amount) >= 200);
  for (let i = 0; i < recent.length; i++) {
    for (let j = i + 1; j < recent.length; j++) {
      const a = recent[i];
      const b = recent[j];
      if (a.counterparty === b.counterparty && a.amount === b.amount && daysBetween(a.date, b.date) <= 3 && !['fuel', 'salaries', 'bank_fees'].includes(a.category)) {
        alerts.push({ type: 'possible_duplicate', severity: 'high', data: { counterparty: a.counterparty, amount: a.amount, dates: [a.date, b.date], transaction_ids: [a.id, b.id] } });
      }
    }
  }

  // 4. Category spending spike: last full month vs the average of the 3 months before it
  const lastM = addMonths(ym(as_of), -1);
  const lastMonth = summarize(acct, monthStart(lastM), monthEnd(lastM)).expenses_by_category;
  const prevMonths = [2, 3, 4].map((i) => addMonths(ym(as_of), -i));
  const prevAvg = {};
  for (const m of prevMonths) for (const c of summarize(acct, monthStart(m), monthEnd(m)).expenses_by_category) prevAvg[c.category] = (prevAvg[c.category] || 0) + c.amount / 3;
  for (const c of lastMonth) {
    if (['savings', 'cash_withdrawal'].includes(c.category)) continue;
    const avg = prevAvg[c.category] || 0;
    if (avg > 0 && c.amount > 1.4 * avg && c.amount - avg >= 1000) {
      alerts.push({ type: 'spending_spike', severity: 'medium', data: { category: c.category, month: lastM, amount: c.amount, usual_monthly: r2(avg), increase_pct: Math.round((c.amount / avg - 1) * 100) } });
    }
  }

  // 5. Seasonal event coming up, with what happened last time
  for (const e of EVENTS) {
    const away = daysBetween(as_of, e.start);
    if (away <= 0 || away > 75) continue;
    const last = EVENTS.filter((x) => x.key === e.key && x.end < as_of).slice(-1)[0];
    let lastImpact = null;
    if (last) {
      const len = daysBetween(last.start, last.end) + 1;
      const during = summarize(acct, last.start, last.end).revenue / len;
      const before = summarize(acct, addDays(last.start, -30), addDays(last.start, -1)).revenue / 30;
      if (before > 0) lastImpact = { period: [last.start, last.end], revenue_change_pct: Math.round((during / before - 1) * 100) };
    }
    alerts.push({ type: 'seasonal_event', severity: 'info', data: { event: e.key, starts: e.start, days_away: away, last_time: lastImpact } });
  }

  // 6. Score milestone (crossed 60 or 70 in the last 30 days)
  const now = computeScore(acct, as_of).score;
  const before = computeScore(acct, addDays(as_of, -30)).score;
  for (const threshold of [70, 60]) {
    if (before < threshold && now >= threshold) {
      alerts.push({ type: 'score_milestone', severity: 'positive', data: { threshold, score: now, previous: before } });
      break;
    }
  }

  // 7. Personal spending share is high (mixing money)
  const s = summarize(acct, addDays(as_of, -30), end);
  const spent = s.outflows - (s.expenses_by_category.find((c) => c.category === 'savings')?.amount || 0);
  const mixedShare = spent ? (s.personal_spending + s.unclassified_spending) / spent : 0;
  if (mixedShare > 0.2) alerts.push({ type: 'mixed_spending', severity: 'low', data: { personal_or_unclassified_share: r2(mixedShare), amount: r2(s.personal_spending + s.unclassified_spending) } });

  const order = { high: 0, medium: 1, positive: 2, info: 3, low: 4 };
  return { as_of, alerts: alerts.sort((a, b) => order[a.severity] - order[b.severity]) };
}

