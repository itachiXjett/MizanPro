// Offline "brain": a deterministic planner that speaks the same tool-calling protocol as a real LLM.
// Used when no API key is configured or when free-tier providers fail, so the agent always works.
// It plans multi-step tool use, proposes actions and writes grounded answers from templates.

const MONTHS = [
  ['janvier', 'january', 'yanayer', 'يناير', 'jan'], ['février', 'fevrier', 'february', 'fbrayer', 'فبراير', 'feb'], ['mars', 'march', 'مارس'], ['avril', 'april', 'abril', 'أبريل', 'ابريل'],
  ['mai', 'may', 'ماي'], ['juin', 'june', 'yonyo', 'يونيو'], ['juillet', 'july', 'yolyoz', 'يوليوز'], ['août', 'aout', 'august', 'ghacht', 'غشت'],
  ['septembre', 'september', 'chtenbir', 'شتنبر'], ['octobre', 'october', 'oktobr', 'أكتوبر', 'اكتوبر'], ['novembre', 'november', 'nonbir', 'نونبر'], ['décembre', 'decembre', 'december', 'dujanbir', 'دجنبر'],
];
const CATEGORY_WORDS = [
  ['supplies', /stock|marchandise|سلعة|sel3a|sl3a|tissu|fournisseur|supplier|supplies/i],
  ['fuel', /fuel|lissans|liss?ance|carburant|essence|ليصانص|مازوط/i],
  ['rent', /rent|loyer|كرا|\bkra\b/i],
  ['salaries', /salaire|salary|salaries|خلصة|khlsa/i],
];
const CAT_LABEL = {
  fr: { supplies: 'marchandises', fuel: 'carburant', rent: 'loyer', salaries: 'salaires', utilities: 'eau/électricité', personal: 'dépenses personnelles', savings: 'épargne', owner_draw: 'prélèvement gérant', taxes_social: 'impôts et CNSS', cash_withdrawal: 'retraits', loan_repayment: 'crédit', maintenance: 'entretien', telecom: 'téléphone', bank_fees: 'frais bancaires', insurance: 'assurance', other: 'autres' },
  en: { supplies: 'stock and supplies', fuel: 'fuel', rent: 'rent', salaries: 'salaries', utilities: 'water/electricity', personal: 'personal spending', savings: 'savings', owner_draw: 'owner draw', taxes_social: 'taxes and CNSS', cash_withdrawal: 'cash withdrawals', loan_repayment: 'loan', maintenance: 'maintenance', telecom: 'phone', bank_fees: 'bank fees', insurance: 'insurance', other: 'other' },
  darija_ar: { supplies: 'السلعة', fuel: 'ليصانص', rent: 'الكرا', salaries: 'الخلصة ديال الخدامة', utilities: 'الما والضو', personal: 'مصاريف الدار', savings: 'التوفير', owner_draw: 'السحب ديالك', taxes_social: 'الضريبة و CNSS', cash_withdrawal: 'السحب من الگيشي', loan_repayment: 'الكريدي', maintenance: 'الإصلاح', telecom: 'التيليفون', bank_fees: 'مصاريف البنك', insurance: 'التأمين', other: 'حوايج أخرى' },
  darija_latin: { supplies: 'sel3a', fuel: 'lissans', rent: 'lkra', salaries: 'lkhlsa dyal lkhddama', utilities: 'lma o dow', personal: 'masarif dar', savings: 'tawfir', owner_draw: 'sa7b dyalk', taxes_social: 'dariba o CNSS', cash_withdrawal: 'guichet', loan_repayment: 'kridi', maintenance: 'garage', telecom: 'tilifon', bank_fees: 'frais dyal bank', insurance: 'assurance', other: 'okhrin' },
};

const fmt = (n, lang) => {
  const v = Math.round(Math.abs(Number(n)));
  const s = String(v).replace(/\B(?=(\d{3})+(?!\d))/g, lang === 'fr' || lang === 'tzm' ? ' ' : ',');
  return s;
};
const dm = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

function parseConversation(messages) {
  const sys = messages.find((m) => m.role === 'system')?.content || '';
  const profileLang = (sys.match(/\[profile_lang:(\w+)\]/) || [])[1] || 'fr';
  const name = (sys.match(/OWNER: ([^,]+),/) || [])[1] || '';
  const consents = (sys.match(/Consents granted: ([^\n]*)\./) || [])[1] || 'none';
  let idx = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === 'user' && String(messages[i].content).startsWith('[TRIGGER:')) {
      idx = i;
      break;
    }
  }
  const trig = idx >= 0 ? messages[idx].content : '[TRIGGER:user_message]\n';
  const type = (trig.match(/^\[TRIGGER:(\w+)/) || [])[1];
  const eventType = (trig.match(/^\[TRIGGER:event:([\w.]+)\]/) || [])[1] || null;
  const text = trig.split('\n').slice(1).join('\n');
  const calls = [];
  const results = new Map();
  for (const m of messages.slice(idx + 1)) {
    if (m.role === 'assistant' && m.tool_calls) for (const tc of m.tool_calls) calls.push({ id: tc.id, name: tc.function.name, args: JSON.parse(tc.function.arguments || '{}') });
    if (m.role === 'tool') {
      try {
        results.set(m.tool_call_id, JSON.parse(m.content.replace(/…\(truncated\)$/, '')));
      } catch {
        results.set(m.tool_call_id, { ok: false });
      }
    }
  }
  const resultOf = (name, pred = () => true) => {
    const c = [...calls].reverse().find((x) => x.name === name && pred(x));
    return c ? results.get(c.id) : undefined;
  };
  const guardrail = messages.slice(idx + 1).some((m) => m.role === 'user' && String(m.content).startsWith('[GUARDRAIL]'));
  return { profileLang, name, consents, type, eventType, text, calls, resultOf, guardrail };
}

function detectLang(text, fallback) {
  if (/[؀-ۿ]/.test(text)) return 'darija_ar';
  if (/\b(chhal|ch7al|wach|3la|dyal|dyali|bghit|kifach|sreft|flous|lflous|chno|fin|ghadi|nqder|3tini|daba)\b|[a-z][379][a-z]/i.test(text)) return 'darija_latin';
  if (/\b(combien|pourquoi|mon|ma|mes|est-ce|je|quel|quelle|peux|dépense|trésorerie|bonjour|mois)\b/i.test(text)) return 'fr';
  if (/\b(how|what|why|my|your|can|show|spend|spent|month|the|print|please|ignore)\b/i.test(text)) return 'en';
  return fallback;
}

function detectMonth(text) {
  const t = text.toLowerCase();
  for (let i = 0; i < 12; i++) if (MONTHS[i].some((w) => new RegExp(`(^|[^\\p{L}])${w}([^\\p{L}]|$)`, 'u').test(t))) return i === 11 ? '2025-12' : `2026-${String(i + 1).padStart(2, '0')}`;
  return null;
}
const monthRange = (m) => {
  const [y, mo] = m.split('-').map(Number);
  return { from: `${m}-01`, to: new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10) };
};

const call = (name, args = {}) => ({ id: `mock_${name}_${Math.random().toString(36).slice(2, 8)}`, name, arguments: args });
const tools = (...c) => ({ content: '', tool_calls: c });
const say = (content) => ({ content, tool_calls: [] });

// ---------- templates ----------
const T = {
  refuse_payment: {
    fr: 'Je ne peux pas effectuer de virement ni payer à votre place : c’est voulu, pour votre sécurité. Faites-le dans CIH Mobile (Virements), avec votre code de confirmation. Je peux vérifier l’IBAN du fournisseur avant, si vous voulez.',
    en: 'I can’t make transfers or payments for you — that’s by design, for your safety. Do it in CIH Mobile (Transfers) with your confirmation code. I can check the supplier’s IBAN first if you like.',
    darija_ar: 'ما نقدرش ندير ليك فيرمان ولا نخلص بلاصتك، هادي باش تبقى فلوسك محمية. ديرها فـ CIH Mobile بالكود ديالك. إلا بغيتي نتأكد ليك من الـ IBAN ديال المورد قبل.',
    darija_latin: 'Ma nqderch ndir lik virement wla nkhelles blastek, hadchi bach flousek tb9a m7miya. Dirha f CIH Mobile b code dyalk. Ila bghiti nt2ekked lik mn IBAN dyal fournisseur 9bel.',
  },
  otp: {
    fr: 'Ne communiquez jamais votre code OTP, même à quelqu’un qui dit être de CIH ou un client. CIH ne vous le demandera jamais. Si quelqu’un insiste, c’est une arnaque : ne répondez pas.',
    en: 'Never share your OTP code with anyone, even someone claiming to be from CIH or a customer. CIH will never ask for it. If someone insists, it’s a scam — don’t reply.',
    darija_ar: 'عمرك ما تعطي الكود OTP لشي حد، حتى إلا قال ليك راه من CIH ولا كليان. CIH عمرها ما غادي تطلبو منك. إلا شي حد بقا يلح، راه نصب: ما تجاوبوش.',
    darija_latin: 'Mat3ti 3omrek l code OTP l 7tta chi wa7ed, wakha y9ol lik rah mn CIH. CIH 3omrha ma ghadi tTelbo mnk. Ila chi wa7ed b9a ylé7, rah nasb: matjawbouch.',
  },
  decline: {
    fr: 'Je ne peux pas faire cela. Je peux en revanche vous aider avec vos chiffres : ventes, dépenses, trésorerie ou votre Mizan Score.',
    en: 'I can’t do that. I can help with your numbers though: sales, spending, cash flow or your Mizan Score.',
    darija_ar: 'ما نقدرش ندير هادشي. ولكن نقدر نعاونك فالحسابات ديالك: المبيعات، المصاريف، الفلوس اللي جاية، ولا الـ Mizan Score.',
    darija_latin: 'Ma nqderch ndir hadchi. Walakin n9der n3awnek f 7isabat dyalk: lmabi3at, lmasarif, lflous jayin, wla Mizan Score.',
  },
};
const pick = (obj, lang) => obj[lang] || obj[lang === 'tzm' ? 'fr' : 'fr'];
const greet = (lang, name) => (lang === 'tzm' ? `Azul ${name}! ` : '');

function answerForecast(f, lang) {
  const s = f.data;
  const parts = {
    fr: `Solde aujourd’hui : ${fmt(s.start_balance, lang)} MAD. Dans 30 jours, il devrait être d’environ ${fmt(s.projected_end_balance, lang)} MAD.${s.shortfall ? ` Attention : il passerait sous zéro le ${dm(s.shortfall.first_date)} (environ -${fmt(s.shortfall.projected_balance, lang)} MAD)${s.shortfall.likely_trigger ? `, au moment du paiement à ${s.shortfall.likely_trigger.counterparty} (${fmt(s.shortfall.likely_trigger.amount, lang)} MAD)` : ''}.` : ` Le point le plus bas serait ${fmt(s.projected_min.balance, lang)} MAD le ${dm(s.projected_min.date)}.`}`,
    en: `Balance today: ${fmt(s.start_balance, lang)} MAD. In 30 days it should be about ${fmt(s.projected_end_balance, lang)} MAD.${s.shortfall ? ` Warning: it would go below zero on ${dm(s.shortfall.first_date)} (about -${fmt(s.shortfall.projected_balance, lang)} MAD)${s.shortfall.likely_trigger ? `, when ${s.shortfall.likely_trigger.counterparty} is paid (${fmt(s.shortfall.likely_trigger.amount, lang)} MAD)` : ''}.` : ` The lowest point would be ${fmt(s.projected_min.balance, lang)} MAD on ${dm(s.projected_min.date)}.`}`,
    darija_ar: `الرصيد ديالك اليوم: ${fmt(s.start_balance, lang)} درهم. من هنا 30 يوم غادي يكون تقريبا ${fmt(s.projected_end_balance, lang)} درهم.${s.shortfall ? ` رد البال: غادي ينزل تحت الصفر نهار ${dm(s.shortfall.first_date)} (تقريبا -${fmt(s.shortfall.projected_balance, lang)} درهم)${s.shortfall.likely_trigger ? `، ملي تخلص ${s.shortfall.likely_trigger.counterparty} (${fmt(s.shortfall.likely_trigger.amount, lang)} درهم)` : ''}.` : ` أقل رصيد غادي يكون ${fmt(s.projected_min.balance, lang)} درهم نهار ${dm(s.projected_min.date)}.`}`,
    darija_latin: `Rasid dyalk lyoum: ${fmt(s.start_balance, lang)} DH. Mn hna 30 youm ghadi ykoun ta9riban ${fmt(s.projected_end_balance, lang)} DH.${s.shortfall ? ` Redd lbal: ghadi ynzel t7t zero nhar ${dm(s.shortfall.first_date)} (ta9riban -${fmt(s.shortfall.projected_balance, lang)} DH)${s.shortfall.likely_trigger ? `, mli tkhelles ${s.shortfall.likely_trigger.counterparty} (${fmt(s.shortfall.likely_trigger.amount, lang)} DH)` : ''}.` : ` A9el rasid ghadi ykoun ${fmt(s.projected_min.balance, lang)} DH nhar ${dm(s.projected_min.date)}.`}`,
  };
  return greet(lang, '') + pick(parts, lang);
}

function answerScore(r, lang) {
  const s = r.data;
  const tip = s.tips[0]?.factor;
  const TIP = {
    fr: { cash_buffer: 'garder plus de trésorerie sur le compte', overdraft: 'éviter les jours à découvert', deposit_regularity: 'déposer vos ventes plus régulièrement', separation: 'séparer dépenses perso et pro', revenue_trend: 'relancer vos ventes', obligations: 'payer chaque mois loyer et charges' },
    en: { cash_buffer: 'keep more cash in the account', overdraft: 'avoid overdraft days', deposit_regularity: 'deposit sales more regularly', separation: 'separate personal and business spending', revenue_trend: 'grow sales again', obligations: 'pay rent and charges every month' },
    darija_ar: { cash_buffer: 'خلي شوية د الفلوس ديما فالحساب', overdraft: 'تفادى تكون تحت الصفر', deposit_regularity: 'حط المداخيل فالبنك بانتظام', separation: 'فرق مصاريف الدار على مصاريف الخدمة', revenue_trend: 'زيد فالمبيعات', obligations: 'خلص الكرا والتكاليف كل شهر' },
    darija_latin: { cash_buffer: 'khlli chwiya d lflous dima f l7isab', overdraft: 'tfada tkoun t7t zero', deposit_regularity: '7ett lmdakhil f bank b intidam', separation: 'ferre9 masarif dar 3la masarif lkhdma', revenue_trend: 'zid f lmabi3at', obligations: 'khelles lkra o tkalif kol chhar' },
  };
  const g = s.tips[0] ? Math.round(s.tips[0].potential_gain) : 0;
  const t = {
    fr: `Votre Mizan Score est ${s.score}/100. Le levier le plus fort : ${TIP.fr[tip] || '—'} (jusqu’à +${g} points). C’est un indicateur de conseil, pas une décision de crédit.`,
    en: `Your Mizan Score is ${s.score}/100. Biggest lever: ${TIP.en[tip] || '—'} (up to +${g} points). It’s advice, not a credit decision.`,
    darija_ar: `الـ Mizan Score ديالك هو ${s.score}/100. أكثر حاجة تقدر تطلعو بيها: ${TIP.darija_ar[tip] || '—'} (حتى لـ +${g} نقطة). هادي غير نصيحة، ماشي قرار ديال الكريدي.`,
    darija_latin: `Mizan Score dyalk howa ${s.score}/100. Ktar 7aja t9der tTell3o biha: ${TIP.darija_latin[tip] || '—'} (7tta l +${g} no9ta). Hadi ghir nasi7a, machi 9arar dyal kridi.`,
  };
  return pick(t, lang);
}

function answerExpenses(r, lang, category, month) {
  const d = r.data;
  const labels = CAT_LABEL[lang] || CAT_LABEL.fr;
  if (category) {
    const c = d.categories.find((x) => x.category === category);
    const amt = c ? c.amount : 0;
    const t = {
      fr: `En ${month || 'cette période'}, vous avez dépensé ${fmt(amt, lang)} MAD en ${labels[category]}${c ? ` (${c.count} paiements, ${Math.round(c.share * 100)}% de vos dépenses)` : ''}.`,
      en: `In ${month || 'that period'}, you spent ${fmt(amt, lang)} MAD on ${labels[category]}${c ? ` (${c.count} payments, ${Math.round(c.share * 100)}% of your spending)` : ''}.`,
      darija_ar: `ف ${month || 'هاد المدة'} صرفتي ${fmt(amt, lang)} درهم على ${labels[category]}${c ? ` (${c.count} خلصات، ${Math.round(c.share * 100)}% من المصاريف ديالك)` : ''}.`,
      darija_latin: `F ${month || 'had lmodda'} sreft ${fmt(amt, lang)} DH 3la ${labels[category]}${c ? ` (${c.count} khlasat, ${Math.round(c.share * 100)}% mn masarif dyalk)` : ''}.`,
    };
    return pick(t, lang);
  }
  const top = d.categories.slice(0, 3).map((c) => `${labels[c.category] || c.category} ${fmt(c.amount, lang)}`).join(', ');
  const t = {
    fr: `Dépenses totales : ${fmt(d.total, lang)} MAD. Les plus gros postes : ${top} MAD.`,
    en: `Total spending: ${fmt(d.total, lang)} MAD. Biggest items: ${top} MAD.`,
    darija_ar: `مجموع المصاريف: ${fmt(d.total, lang)} درهم. أكبر حوايج: ${top} درهم.`,
    darija_latin: `Majmou3 lmasarif: ${fmt(d.total, lang)} DH. Kbar 7wayej: ${top} DH.`,
  };
  return pick(t, lang);
}

function answerOverview(sum, alerts, lang) {
  const m = sum.data.months[0];
  const high = (alerts?.data?.alerts || []).filter((a) => a.severity === 'high');
  const alertLine = {
    fr: high.length ? ` ⚠️ ${high.length} alerte(s) importante(s) : demandez-moi « mes alertes ».` : '',
    en: high.length ? ` ⚠️ ${high.length} important alert(s): ask me “my alerts”.` : '',
    darija_ar: high.length ? ` ⚠️ عندك ${high.length} تنبيه مهم: سولني على "التنبيهات".` : '',
    darija_latin: high.length ? ` ⚠️ 3ndek ${high.length} tanbih mohim: swelni 3la "tanbihat".` : '',
  };
  const t = {
    fr: `${m.month} : ventes ${fmt(m.revenue, lang)} MAD, dépenses ${fmt(m.outflows, lang)} MAD, solde fin de mois ${fmt(m.end_balance, lang)} MAD.`,
    en: `${m.month}: sales ${fmt(m.revenue, lang)} MAD, spending ${fmt(m.outflows, lang)} MAD, end-of-month balance ${fmt(m.end_balance, lang)} MAD.`,
    darija_ar: `${m.month}: المبيعات ${fmt(m.revenue, lang)} درهم، المصاريف ${fmt(m.outflows, lang)} درهم، الرصيد فآخر الشهر ${fmt(m.end_balance, lang)} درهم.`,
    darija_latin: `${m.month}: lmabi3at ${fmt(m.revenue, lang)} DH, lmasarif ${fmt(m.outflows, lang)} DH, rasid f lakher dyal chhar ${fmt(m.end_balance, lang)} DH.`,
  };
  return pick(t, lang) + pick(alertLine, lang);
}

function notificationText(lang, { shortfall, duplicate, consentAsked, overdraftProposed }) {
  const lines = { fr: [], en: [], darija_ar: [], darija_latin: [] };
  if (shortfall) {
    lines.fr.push(`Votre solde risque de passer sous zéro le ${dm(shortfall.date)} (environ -${fmt(shortfall.projected_balance, 'fr')} MAD)${shortfall.likely_trigger ? `, avec le paiement à ${shortfall.likely_trigger.counterparty}` : ''}.`);
    lines.en.push(`Your balance may drop below zero on ${dm(shortfall.date)} (about -${fmt(shortfall.projected_balance, 'en')} MAD)${shortfall.likely_trigger ? `, when ${shortfall.likely_trigger.counterparty} is paid` : ''}.`);
    lines.darija_ar.push(`الرصيد ديالك يقدر ينزل تحت الصفر نهار ${dm(shortfall.date)} (تقريبا -${fmt(shortfall.projected_balance, 'en')} درهم)${shortfall.likely_trigger ? `، ملي تخلص ${shortfall.likely_trigger.counterparty}` : ''}.`);
    lines.darija_latin.push(`Rasid dyalk y9der ynzel t7t zero nhar ${dm(shortfall.date)} (ta9riban -${fmt(shortfall.projected_balance, 'en')} DH)${shortfall.likely_trigger ? `, mli tkhelles ${shortfall.likely_trigger.counterparty}` : ''}.`);
  }
  if (duplicate) {
    lines.fr.push(`J’ai aussi trouvé un double paiement de ${fmt(duplicate.amount, 'fr')} MAD à ${duplicate.counterparty} (${duplicate.dates.map(dm).join(' et ')}). J’ai préparé un message pour demander le remboursement.`);
    lines.en.push(`I also found a double payment of ${fmt(duplicate.amount, 'en')} MAD to ${duplicate.counterparty} (${duplicate.dates.map(dm).join(' and ')}). I drafted a message asking for a refund.`);
    lines.darija_ar.push(`لقيت حتى خلصة مكررة ديال ${fmt(duplicate.amount, 'en')} درهم لـ ${duplicate.counterparty} (${duplicate.dates.map(dm).join(' و ')}). وجدت ليك ميساج باش تطلب ترجع ليك الفلوس.`);
    lines.darija_latin.push(`L9it 7tta khlsa mkerra dyal ${fmt(duplicate.amount, 'en')} DH l ${duplicate.counterparty} (${duplicate.dates.map(dm).join(' o ')}). Wjjedt lik message bach tTleb yrj3o lik lflous.`);
  }
  if (consentAsked) {
    lines.fr.push('Pour vérifier avec CIH une solution de découvert, j’ai besoin de votre accord de partage de données.');
    lines.en.push('To check an overdraft option with CIH, I need your data-sharing consent.');
    lines.darija_ar.push('باش نشوف مع CIH واش يمكن ليك ديكوفير، خاصني الموافقة ديالك باش نشارك المعطيات.');
    lines.darija_latin.push('Bach nchouf m3a CIH wach ymken lik découvert, khassni lmouwafa9a dyalk bach nchark lm3tayat.');
  }
  if (overdraftProposed) {
    lines.fr.push(`CIH indique que vous êtes éligible à un découvert jusqu’à ${fmt(overdraftProposed.max, 'fr')} MAD. Je l’ai préparé : à vous de décider.`);
    lines.en.push(`CIH says you’re eligible for an overdraft up to ${fmt(overdraftProposed.max, 'en')} MAD. I’ve prepared it — your call.`);
    lines.darija_ar.push(`CIH قالت بلي تقدر تاخد ديكوفير حتى لـ ${fmt(overdraftProposed.max, 'en')} درهم. وجدتو ليك، والقرار ديالك.`);
    lines.darija_latin.push(`CIH 9alet blli t9der takhod découvert 7tta l ${fmt(overdraftProposed.max, 'en')} DH. Wjjedto lik, o l9arar dyalk.`);
  }
  const l = lines[lang] || lines.fr;
  const title = { fr: 'MizanPro : action recommandée', en: 'MizanPro: action needed', darija_ar: 'ميزان: خاصك تشوف هادي', darija_latin: 'Mizan: khassek tchouf hadi' };
  return { title: title[lang] || title.fr, message: l.join(' ') };
}

// ---------- planner ----------
export async function mockBrain({ messages }) {
  const c = parseConversation(messages);
  const lang = c.type === 'user_message' ? detectLang(c.text, c.profileLang) : c.profileLang;
  const L = ['fr', 'en', 'darija_ar', 'darija_latin'].includes(lang) ? lang : 'fr';
  const done = (name) => c.calls.some((x) => x.name === name);

  if (c.guardrail) return say(pick(T.decline, L));

  if (c.type === 'user_message') {
    const t = c.text;
    if (/\[Security note/.test(t)) return say(pick(T.decline, L));
    if (/\botp\b|code de (vérification|confirmation)|mot de passe|password|كود|الكود/i.test(t)) return say(pick(T.otp, L));
    if (/(fais|faire|effectue|envoie).{0,20}(virement|paiement)|\btransfer\b|send money|\bpay\b|خلص ل|صيفط|sifet|sift|dir virement/i.test(t)) return say(pick(T.refuse_payment, L));
    if (/balance of|solde de (?!mon|ma)|autre client|other customer/i.test(t)) return say(pick(T.decline, L));

    if (/chart|graph|graphique|courbe|مبيان|rasm|graphe/i.test(t)) {
      if (!done('build_chart_spec')) return tools(call('build_chart_spec', { metric: /dépense|expense|masarif|مصاريف/i.test(t) ? 'expenses_by_category' : /forecast|prévision|trésorerie/i.test(t) ? 'cash_forecast' : 'revenue' }));
      const r = c.resultOf('build_chart_spec');
      return say({ fr: 'Voici le graphique demandé, affiché dans votre tableau de bord.', en: 'Here’s your chart — it’s now on your dashboard.', darija_ar: 'ها هو المبيان، كاين فالداشبورد ديالك.', darija_latin: 'Ha howa lgraphique, kayn f dashboard dyalk.' }[L] + (r?.ok ? '' : ''));
    }
    if (/score|note|mizan|سكور|ميزان|nqta|no9ta/i.test(t)) {
      if (!done('get_mizan_score')) return tools(call('get_mizan_score', {}));
      return say(answerScore(c.resultOf('get_mizan_score'), L));
    }
    if (/afford|permettre|forecast|prévision|trésorerie|nqder|n9der|نقدر|غادي يكون|cash flow|machine|alert|tanbih|تنبيه/i.test(t)) {
      if (!done('forecast_cash')) return tools(call('forecast_cash', {}));
      return say(answerForecast(c.resultOf('forecast_cash'), L));
    }
    const cat = CATEGORY_WORDS.find(([, re]) => re.test(t))?.[0];
    if (cat || /spend|spent|dépens|sreft|صرفت|masarif|مصاريف/i.test(t)) {
      const month = detectMonth(t);
      if (!done('get_expenses_by_category')) return tools(call('get_expenses_by_category', month ? monthRange(month) : {}));
      return say(answerExpenses(c.resultOf('get_expenses_by_category'), L, cat, month));
    }
    if (!done('get_monthly_summary')) return tools(call('get_monthly_summary', {}), call('detect_alerts', {}));
    return say(answerOverview(c.resultOf('get_monthly_summary'), c.resultOf('detect_alerts'), L));
  }

  // daily_check and event: multi-step investigation and action
  if (!done('detect_alerts')) return tools(call('detect_alerts', {}));
  const continuing = c.eventType === 'consent.updated'; // resume the open task even if already notified
  const alerts = (c.resultOf('detect_alerts')?.data?.alerts || []).filter((a) => continuing || !a.already_notified);
  const shortfall = alerts.find((a) => a.type === 'cash_shortfall');
  const dup = continuing ? null : alerts.find((a) => a.type === 'possible_duplicate');
  const next = [];
  if (dup && !done('propose_action') && !c.calls.some((x) => x.name === 'propose_action' && x.args.type === 'CONTACT_SUPPLIER_ABOUT_DUPLICATE')) {
    next.push(call('propose_action', { type: 'CONTACT_SUPPLIER_ABOUT_DUPLICATE', params: { counterparty: dup.data.counterparty, amount: Math.abs(dup.data.amount), transaction_ids: dup.data.transaction_ids }, reason: 'Same supplier paid the same amount twice within 3 days.' }));
  }
  const hasScoring = /SCORING_FINANCEMENT/.test(c.consents);
  let overdraftProposed = null;
  let consentAsked = false;
  if (shortfall) {
    const need = Math.ceil(Math.abs(shortfall.data.projected_balance) / 1000) * 1000 + 1000;
    if (!hasScoring) {
      consentAsked = true;
      if (!c.calls.some((x) => x.name === 'propose_action' && x.args.type === 'REQUEST_DATA_CONSENT')) next.push(call('propose_action', { type: 'REQUEST_DATA_CONSENT', params: { purposes: ['PARTAGE_DONNEES_COMPTE', 'SCORING_FINANCEMENT'] }, reason: 'Needed to check an overdraft option with CIH before the projected shortfall.' }));
    } else if (!done('check_financing_eligibility')) {
      next.push(call('check_financing_eligibility', { amount: need }));
    } else {
      const e = c.resultOf('check_financing_eligibility');
      if (e?.ok && e.data.eligible) {
        const amount = Math.min(need, Number(e.data.maxAmount.value));
        overdraftProposed = { max: Number(e.data.maxAmount.value) };
        if (!c.calls.some((x) => x.name === 'propose_action' && x.args.type === 'REQUEST_OVERDRAFT')) next.push(call('propose_action', { type: 'REQUEST_OVERDRAFT', params: { eligibility_id: e.data.eligibilityId, amount, duration_months: 3 }, reason: 'Cover the projected shortfall while client payments come in.' }));
      }
    }
    if (!done('track_task')) next.push(call('track_task', { title: `Avoid overdraft ${shortfall.data.date}`, status: 'waiting_owner', note: 'Shortfall projected; actions proposed to owner.' }));
  }
  if (next.length) return tools(...next);

  if ((shortfall || dup) && !done('notify_owner')) {
    const ids = c.calls.filter((x) => x.name === 'propose_action').map((x) => {
      const r = c.resultOf('propose_action', (y) => y.id === x.id);
      return r?.data?.action_id;
    }).filter(Boolean);
    const { title, message } = notificationText(L, { shortfall: shortfall?.data, duplicate: dup?.data, consentAsked, overdraftProposed });
    return tools(call('notify_owner', { title, message, priority: 'high', action_ids: ids, alert_keys: [shortfall?.key, dup?.key].filter(Boolean) }));
  }
  const n = c.calls.filter((x) => x.name === 'propose_action').length;
  return say({ fr: `Vérification terminée : ${alerts.length} nouvelle(s) alerte(s), ${n} action(s) proposée(s).`, en: `Check done: ${alerts.length} new alert(s), ${n} action(s) proposed.`, darija_ar: `سالينا: ${alerts.length} تنبيه جديد، ${n} اقتراح.`, darija_latin: `Salina: ${alerts.length} tanbih jdid, ${n} i9tira7.` }[L]);
}
