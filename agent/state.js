// Everything the dashboard needs in one call.
import { executeTool } from '../tools/registry.js';
import { getAccount, defaultAsOf, addDays, addMonths } from '../tools/lib.js';
import { integrationStatus, getCih } from '../cih/connector.js';
import { loadMemory } from './memory.js';
import { providerChain } from './llm.js';

export const BUSINESSES = ['biz_fatima', 'biz_hanout', 'biz_cafe', 'biz_taxi'];

export async function getState(businessId) {
  const acct = getAccount(businessId);
  const as_of = defaultAsOf(acct);
  const s = { business_id: businessId, as_of };
  const t = (name, args = {}) => {
    const r = executeTool(name, args, s);
    return r.ok ? r.data : null;
  };
  const mem = await loadMemory(businessId);
  const lastMonth = t('get_monthly_summary').months[0];
  const prevM = addMonths(lastMonth.month, -1);
  const prevMonth = prevM >= acct.profile.data_start.slice(0, 7) ? t('get_monthly_summary', { from_month: prevM }).months[0] : null;
  return {
    as_of,
    profile: t('get_business_profile'),
    kpis: { last_month: lastMonth, previous_month: prevMonth },
    score: t('get_mizan_score'),
    alerts: t('detect_alerts').alerts,
    forecast: t('forecast_cash'),
    charts: {
      revenue: t('build_chart_spec', { metric: 'revenue', from: acct.profile.data_start, to: acct.profile.data_end }),
      expenses: t('build_chart_spec', { metric: 'expenses_by_category', from: addDays(as_of, -30), to: addDays(as_of, -1) }),
      cash_forecast: t('build_chart_spec', { metric: 'cash_forecast' }),
      score_history: t('build_chart_spec', { metric: 'score_history' }),
    },
    agent: {
      pending_actions: mem.actions.filter((a) => a.status === 'pending'),
      recent_actions: mem.actions.filter((a) => a.status !== 'pending').slice(-10).reverse(),
      notifications: mem.notifications.slice(-10).reverse(),
      tasks: mem.tasks.slice(-10).reverse(),
      consents: mem.consents,
      audit: mem.audit.slice(-15).reverse(),
      brain_chain: providerChain(),
    },
    cih: { mode: getCih().mode, integration: integrationStatus(getCih().mode) },
  };
}
