import { tierAtLeast } from '@/lib/app';
import { money, pick } from '@/lib/core/i18n';
import type { PageCtx } from '@/lib/core/page';
import { appTimeZone, isDate, localDate } from '@/lib/core/time';
import { getStore } from '@/lib/core/store';
import { findAnomalies } from '@/lib/domain/anomalies';
import { platformTotals, rangeBooks, type DayBook } from '@/lib/domain/books';
import { rangeCashEvents } from '@/lib/domain/cash-events';
import { giftEverSeen, giftSummary } from '@/lib/domain/giftcards';
import { ACCOUNTS, journal } from '@/lib/domain/journal';
import { recentSettlements, type SettlementRecord } from '@/lib/domain/settlements';
import { Icon } from './icons';
import { Banner, Bars, Card, Empty, Stat } from './ui';

// 4CCOUNTING screens (lib/domain `sections`): overview, sales journal, GST/QST by month, platforms, exports.
// Every screen needs books.view (manager by default); the period comes from the address (?from=&to= or ?month=).
const DAY = 86400_000;
type Sum = 'netSalesCents' | 'gstCents' | 'qstCents' | 'tipCents' | 'refundsCents' | 'grossCents' | 'payments';
const sum = (days: DayBook[], k: Sum) => days.reduce((s, d) => s + d[k], 0);

function period(query: Record<string, string> | undefined, days = 7): { from: string; to: string } {
  const to = isDate(query?.to ?? '') ? query!.to : localDate();
  const from = isDate(query?.from ?? '') ? query!.from : localDate(Date.parse(`${to}T12:00:00Z`) - (days - 1) * DAY);
  return from <= to ? { from, to } : { from: to, to: from };
}

function monthRange(month: string): { from: string; to: string } {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}` };
}

export async function Panel({ ctx, section, query }: { ctx: PageCtx; section: string; query?: Record<string, string> }) {
  switch (section) {
    case '': return <Overview ctx={ctx} />;
    case 'days': return <Journal ctx={ctx} query={query} />;
    case 'taxes': return <Taxes ctx={ctx} query={query} />;
    case 'platforms': return <Platforms ctx={ctx} query={query} />;
    case 'cash-events': return <CashEvents ctx={ctx} query={query} />;
    case 'export': return <Export ctx={ctx} query={query} />;
    case 'settlements': return <Settlements ctx={ctx} query={query} />;
    case 'giftcards': return <GiftCards ctx={ctx} query={query} />;
    case 'journal': return <JournalEntries ctx={ctx} query={query} />;
    case 'anomalies': return <Anomalies ctx={ctx} query={query} />;
    case 'privacy': return <Privacy ctx={ctx} query={query} />;
    default: return null;
  }
}

const maxDays = (ctx: PageCtx) => (tierAtLeast(ctx.tier, 'vip') ? 400 : 31);

function PeriodForm({ lang, from, to, action }: { lang: 'fr' | 'en'; from: string; to: string; action: string }) {
  return (
    <form method="get" action={action} className="row">
      <div className="field"><label htmlFor="from">{pick(lang, 'Du', 'From')}</label><input id="from" name="from" type="date" defaultValue={from} /></div>
      <div className="field"><label htmlFor="to">{pick(lang, 'Au', 'To')}</label><input id="to" name="to" type="date" defaultValue={to} /></div>
      <button type="submit" className="ghost">{pick(lang, 'Afficher', 'Show')}</button>
    </form>
  );
}

async function Overview({ ctx }: { ctx: PageCtx }) {
  const { lang, merchantId } = ctx;
  const { from, to } = period(undefined, 7);
  const r = await rangeBooks(merchantId!, from, to, 31);
  if (!r.ok) return <Banner tone="warn">{r.error}</Banner>;
  const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString(lang === 'en' ? 'en-CA' : 'fr-CA', { weekday: 'short', day: 'numeric', month: 'short' });
  return (
    <>
      <div className="grid">
        <Stat label={pick(lang, 'Ventes nettes (7 j)', 'Net sales (7 d)')} value={money(sum(r.days, 'netSalesCents'), lang)} note={`${sum(r.days, 'payments')} ${pick(lang, 'paiements', 'payments')}`} />
        <Stat label="TPS / GST" value={money(sum(r.days, 'gstCents'), lang)} />
        <Stat label="TVQ / QST" value={money(sum(r.days, 'qstCents'), lang)} />
        <Stat label={pick(lang, 'Pourboires', 'Tips')} value={money(sum(r.days, 'tipCents'), lang)} />
        <Stat label={pick(lang, 'Remboursements', 'Refunds')} value={money(sum(r.days, 'refundsCents'), lang)} tone={sum(r.days, 'refundsCents') ? 'warn' : undefined} />
      </div>
      <Card title={pick(lang, 'Ventes nettes par jour', 'Net sales per day')} icon="chart" sub={`${from} → ${to}`}
        right={ctx.can('books.export') ? <a className="btn ghost" href={`/api/reports/csv?from=${from}&to=${to}`}><Icon name="download" size={16} /> CSV</a> : undefined}>
        <Bars rows={r.days.map((d) => ({ label: day(d.date), value: d.netSalesCents, shown: money(d.netSalesCents, lang), note: `${d.payments} ${pick(lang, 'paiements', 'payments')}` }))} empty={pick(lang, 'Aucune vente sur la période.', 'No sale in the period.')} />
      </Card>
      {r.days.some((d) => d.estimatedTax) && <p className="muted small">{pick(lang, '* Certains paiements n’indiquent pas leurs taux : taxes réparties 5 : 9,975 (estimé).', '* Some payments do not list their rates: taxes split 5 : 9.975 (estimated).')}</p>}
    </>
  );
}

async function Journal({ ctx, query }: { ctx: PageCtx; query?: Record<string, string> }) {
  const { lang, merchantId } = ctx;
  const { from, to } = period(query, 7);
  const r = await rangeBooks(merchantId!, from, to, maxDays(ctx));
  const tenders = r.ok ? [...new Set(r.days.flatMap((d) => Object.keys(d.byTender)))] : [];
  return (
    <>
      <Card title={pick(lang, 'Période', 'Period')} icon="calendar" sub={pick(lang, `Jusqu’à ${maxDays(ctx)} jours par rapport.`, `Up to ${maxDays(ctx)} days per report.`)}
        right={r.ok && ctx.can('books.export') ? <a className="btn ghost" href={`/api/reports/csv?from=${from}&to=${to}`}><Icon name="download" size={16} /> CSV</a> : undefined}>
        <PeriodForm lang={lang} from={from} to={to} action="/app/days" />
      </Card>
      {!r.ok ? <Banner tone="warn">{r.error}</Banner> : (
        <Card title={`${from} → ${to}`} icon="list">
          <div className="table-wrap"><table>
            <thead><tr><th>Date</th><th className="right">#</th><th className="right">{pick(lang, 'Brut', 'Gross')}</th><th className="right">{pick(lang, 'Nettes', 'Net')}</th><th className="right">TPS</th><th className="right">TVQ</th><th className="right">{pick(lang, 'Pourb.', 'Tips')}</th><th className="right">{pick(lang, 'Remb.', 'Refunds')}</th>{tenders.map((t) => <th key={t} className="right">{t}</th>)}</tr></thead>
            <tbody>{r.days.map((d) => <tr key={d.date}><td className="nowrap">{d.date}{d.estimatedTax ? ' *' : ''}</td><td className="right">{d.payments}</td><td className="right">{money(d.grossCents, lang)}</td><td className="right">{money(d.netSalesCents, lang)}</td><td className="right">{money(d.gstCents, lang)}</td><td className="right">{money(d.qstCents, lang)}</td><td className="right">{money(d.tipCents, lang)}</td><td className="right">{money(d.refundsCents, lang)}</td>{tenders.map((t) => <td key={t} className="right">{money(d.byTender[t] ?? 0, lang)}</td>)}</tr>)}</tbody>
            <tfoot><tr><th>Total</th><th className="right">{sum(r.days, 'payments')}</th><th className="right">{money(sum(r.days, 'grossCents'), lang)}</th><th className="right">{money(sum(r.days, 'netSalesCents'), lang)}</th><th className="right">{money(sum(r.days, 'gstCents'), lang)}</th><th className="right">{money(sum(r.days, 'qstCents'), lang)}</th><th className="right">{money(sum(r.days, 'tipCents'), lang)}</th><th className="right">{money(sum(r.days, 'refundsCents'), lang)}</th>{tenders.map((t) => <th key={t} className="right">{money(r.days.reduce((s, d) => s + (d.byTender[t] ?? 0), 0), lang)}</th>)}</tr></tfoot>
          </table></div>
          {r.days.some((d) => d.estimatedTax) && <p className="muted small">{pick(lang, '* Taxes réparties 5 : 9,975 (le paiement n’indique pas ses taux).', '* Taxes split 5 : 9.975 (the payment does not list its rates).')}</p>}
        </Card>
      )}
    </>
  );
}

async function Taxes({ ctx, query }: { ctx: PageCtx; query?: Record<string, string> }) {
  const { lang, merchantId } = ctx;
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(query?.month ?? '') ? query!.month : localDate().slice(0, 7);
  const { from, to } = monthRange(month);
  const r = await rangeBooks(merchantId!, from, to, 31);
  const monthName = new Date(`${from}T12:00:00Z`).toLocaleDateString(lang === 'en' ? 'en-CA' : 'fr-CA', { month: 'long', year: 'numeric' });
  const months = Array.from({ length: 12 }, (_, i) => { const d = new Date(); d.setUTCDate(15); d.setUTCMonth(d.getUTCMonth() - i); return d.toISOString().slice(0, 7); });
  return (
    <>
      <Card title={pick(lang, 'Mois', 'Month')} icon="calendar">
        <form method="get" action="/app/taxes" className="row">
          <div className="field"><label htmlFor="month">{pick(lang, 'Mois', 'Month')}</label><select id="month" name="month" defaultValue={month}>{months.map((m) => <option key={m} value={m}>{m}</option>)}</select></div>
          <button type="submit" className="ghost">{pick(lang, 'Afficher', 'Show')}</button>
        </form>
      </Card>
      {!r.ok ? <Banner tone="warn">{r.error}</Banner> : (
        <>
          <div className="grid">
            <Stat label={`TPS / GST · ${monthName}`} value={money(sum(r.days, 'gstCents'), lang)} note={pick(lang, '5 % — Agence du revenu du Canada', '5% — Canada Revenue Agency')} />
            <Stat label={`TVQ / QST · ${monthName}`} value={money(sum(r.days, 'qstCents'), lang)} note={pick(lang, '9,975 % — Revenu Québec', '9.975% — Revenu Québec')} />
            <Stat label={pick(lang, 'Ventes taxables nettes', 'Net taxable sales')} value={money(sum(r.days, 'netSalesCents'), lang)} />
          </div>
          <Card title={pick(lang, 'Par jour', 'Per day')} icon="tax">
            <Bars rows={r.days.filter((d) => d.gstCents + d.qstCents > 0).map((d) => ({ label: d.date, value: d.gstCents + d.qstCents, shown: money(d.gstCents + d.qstCents, lang), note: `TPS ${money(d.gstCents, lang)} · TVQ ${money(d.qstCents, lang)}` }))} empty={pick(lang, 'Aucune taxe perçue ce mois-ci.', 'No tax collected this month.')} />
          </Card>
          <p className="muted small">{pick(lang, 'Ce sont les taxes perçues selon Clover. Les remises (et les crédits de taxe sur intrants) restent le travail de votre comptable. Les reçus Revenu Québec (MEV) sont produits par TAKATAK MEV.', 'These are the taxes collected per Clover. Remittances (and input tax credits) stay your accountant’s job. Revenu Québec receipts (MEV) are produced by TAKATAK MEV.')}</p>
        </>
      )}
    </>
  );
}

async function Platforms({ ctx, query }: { ctx: PageCtx; query?: Record<string, string> }) {
  const { lang, merchantId } = ctx;
  const { from, to } = period(query, 30);
  const list = await platformTotals(merchantId!, from, to);
  const NAMES: Record<string, string> = { uber_eats: 'Uber Eats', doordash: 'DoorDash', skip: 'Skip', too_good_to_go: 'Too Good To Go' };
  return (
    <>
      <Card title={pick(lang, 'Période', 'Period')} icon="calendar"><PeriodForm lang={lang} from={from} to={to} action="/app/platforms" /></Card>
      <Card title={pick(lang, 'Ventes des plateformes (Food Hub)', 'Platform sales (Food Hub)')} icon="truck" sub={pick(lang, 'Les plateformes encaissent et versent ces ventes : elles ne sont pas des paiements Clover.', 'The platforms collect and pay out these sales: they are not Clover payments.')}>
        {list.length === 0 ? <Empty icon="truck">{pick(lang, 'Aucune — branchez la suite TAKATAK (Food Hub) pour voir Uber Eats, DoorDash, Skip…', 'None — connect the TAKATAK Suite (Food Hub) to see Uber Eats, DoorDash, Skip…')}</Empty>
          : <Bars rows={list.map((p) => ({ label: NAMES[p.channel] ?? p.channel, value: p.totalCents, shown: money(p.totalCents, lang), note: `${p.orders} ${pick(lang, 'commandes', 'orders')}` }))} />}
      </Card>
    </>
  );
}

async function CashEvents({ ctx, query }: { ctx: PageCtx; query?: Record<string, string> }) {
  const { lang, merchantId } = ctx;
  // Default missing filters only. Do not silently reorder or replace user input.
  const defaults = period({ to: query?.to ?? '' }, 7);
  const from = query?.from ?? defaults.from;
  const to = query?.to ?? defaults.to;
  const currency = new Intl.NumberFormat(lang === 'en' ? 'en-CA' : 'fr-CA', { style: 'currency', currency: 'CAD' });
  // Intl accepts exact decimal strings. Dividing large integer cents by 100 can lose a cent.
  const change = (cents: number) => currency.format((String(cents) + 'e-2') as Intl.StringNumericLiteral);
  const r = await rangeCashEvents(merchantId!, from, to, maxDays(ctx));
  const fmt = new Intl.DateTimeFormat(lang === 'en' ? 'en-CA' : 'fr-CA', {
    timeZone: appTimeZone(), dateStyle: 'short', timeStyle: 'medium',
  });
  const types: Record<string, [string, string]> = {
    LOAD: ['Ajout de comptant', 'Cash load'],
    TRANSACTION: ['Transaction comptant', 'Cash transaction'],
    OPEN: ['Ouverture du tiroir', 'Drawer opened'],
    ADJUSTMENT: ['Ajustement', 'Adjustment'],
    COUNT: ['Comptage', 'Count'],
    UNLOAD: ['Retrait de comptant', 'Cash unload'],
  };
  return (
    <>
      <Card title={pick(lang, 'Période', 'Period')} icon="calendar" sub={pick(lang, 'Jusqu’à ' + maxDays(ctx) + ' jours par rapport.', 'Up to ' + maxDays(ctx) + ' days per report.')}>
        <PeriodForm lang={lang} from={from} to={to} action="/app/cash-events" />
      </Card>
      {!r.ok ? <Banner tone="warn">{pick(lang, 'Journal de caisse indisponible. Vérifiez la période ou réessayez plus tard.', r.error)}</Banner> : (
        <>
          <Card title={pick(lang, 'Journal Clover des événements de caisse', 'Clover cash event log')} icon="bank" sub={from + ' → ' + to}>
            {r.truncated && <Banner tone="warn">{pick(lang, 'Plus de 10 000 événements : réduisez la période pour afficher une liste complète.', 'More than 10,000 events: narrow the period to view a complete list.')}</Banner>}
            {r.events.length === 0 ? <Empty icon="bank">{pick(lang, 'Aucun événement de caisse sur cette période.', 'No cash events in this period.')}</Empty> : (
              <div className="table-wrap">
                <table className="table">
                  <thead><tr>
                    <th>{pick(lang, 'Date / heure', 'Date / time')}</th>
                    <th>{pick(lang, 'Événement', 'Event')}</th>
                    <th className="right">{pick(lang, 'Variation', 'Change')}</th>
                    <th>{pick(lang, 'Employé', 'Employee')}</th>
                    <th>{pick(lang, 'Appareil', 'Device')}</th>
                    <th>{pick(lang, 'Note', 'Note')}</th>
                  </tr></thead>
                  <tbody>{r.events.map((e) => (
                    <tr key={e.id}>
                      <td className="nowrap">{fmt.format(new Date(e.timestamp))}</td>
                      <td>{types[e.type] ? pick(lang, types[e.type][0], types[e.type][1]) : e.type}</td>
                      <td className="right">{change(e.amountChange)}</td>
                      <td>{e.employeeName ?? '—'}</td>
                      <td>{e.deviceName ?? '—'}</td>
                      <td>{e.note ?? '—'}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            )}
          </Card>
          <p className="muted small">{pick(lang, 'Lecture seule. Les variations restent séparées des ventes, des taxes et du rapprochement; aucun total comptable n’est déduit.', 'Read only. Cash changes remain separate from sales, taxes and settlement reconciliation; no accounting total is inferred.')}</p>
        </>
      )}
    </>
  );
}

function Export({ ctx, query }: { ctx: PageCtx; query?: Record<string, string> }) {
  const { lang } = ctx;
  const { from, to } = period(query, 7);
  return (
    <Card title={pick(lang, 'Exporter une période', 'Export a period')} icon="download" sub={pick(lang, 'Une ligne par jour, taxes séparées, une colonne par mode de paiement.', 'One line per day, taxes split, one column per tender.')}>
      <form action="/api/reports/csv" method="get" className="row">
        <div className="field"><label htmlFor="from">{pick(lang, 'Du', 'From')}</label><input id="from" name="from" type="date" defaultValue={from} /></div>
        <div className="field"><label htmlFor="to">{pick(lang, 'Au', 'To')}</label><input id="to" name="to" type="date" defaultValue={to} /></div>
        <button type="submit"><Icon name="download" size={16} /> CSV</button>
      </form>
      <p className="muted small">{tierAtLeast(ctx.tier, 'vip') ? pick(lang, 'Jusqu’à 400 jours par export (VIP).', 'Up to 400 days per export (VIP).') : pick(lang, 'Jusqu’à 31 jours par export (400 jours : VIP).', 'Up to 31 days per export (400 days: VIP).')}</p>
      <p className="muted small">{pick(lang, 'Les reçus Revenu Québec (MEV) sont produits par TAKATAK MEV, pas par cette app.', 'Revenu Québec receipts (MEV) are produced by TAKATAK MEV, not by this app.')}</p>
    </Card>
  );
}


async function Settlements({ ctx, query }: { ctx: PageCtx; query?: Record<string, string> }) {
  const { lang, merchantId } = ctx;
  const rows = await recentSettlements(merchantId!);
  const imported = Number(query?.imported); const unchanged = Number(query?.unchanged);
  const basis = (b: SettlementRecord['grossBasis']) => (b === 'settled' ? pick(lang, 'avec pourboires', 'with tips') : pick(lang, 'sans pourboires', 'without tips'));
  return (
    <>
      {query?.error && <Banner tone="stop">{pick(lang, 'Import refusé — rien n’a été enregistré : ', 'Import refused — nothing was saved: ')}{String(query.error).slice(0, 300)}</Banner>}
      {Number.isFinite(imported) && query?.imported !== undefined && <Banner>{pick(lang, `${imported} versement(s) rapproché(s), ${Number.isFinite(unchanged) ? unchanged : 0} déjà présent(s) et inchangé(s).`, `${imported} settlement(s) reconciled, ${Number.isFinite(unchanged) ? unchanged : 0} already present and unchanged.`)}</Banner>}
      <Card title={pick(lang, 'Importer un relevé de versements', 'Import a settlement statement')} icon="bank"
        sub={pick(lang, 'Chaque paiement Clover doit être identifié et vérifié. Aucun montant manquant n’est remplacé par zéro.', 'Every Clover payment must be identified and verified. Missing amounts are never replaced with zero.')}
        right={<a className="btn ghost" href="/api/reconciliation/template">{pick(lang, 'Télécharger le modèle CSV', 'Download CSV template')}</a>}>
        {ctx.can('reconciliation.import') ? (
          <form action="/api/reconciliation/settlements" method="post" encType="multipart/form-data" className="row">
            <div className="field"><label htmlFor="settlement-file">{pick(lang, 'Fichier CSV normalisé', 'Normalized CSV file')}</label><input id="settlement-file" name="file" type="file" accept=".csv,text/csv" required /></div>
            <button type="submit">{pick(lang, 'Importer et rapprocher', 'Import and reconcile')}</button>
          </form>
        ) : <Banner tone="warn">{pick(lang, 'Votre rôle ne permet pas l’import de relevés.', 'Your role cannot import statements.')}</Banner>}
      </Card>
      <Card title={pick(lang, 'Versements rapprochés', 'Reconciled settlements')} icon="list" sub={pick(lang, 'Les 100 derniers relevés vérifiés pour ce marchand.', 'The latest 100 verified statements for this merchant.')}>
        {rows.length === 0 ? <Empty icon="bank">{pick(lang, 'Aucun relevé importé.', 'No statements imported.')}</Empty> : (
          <div className="table-wrap"><table>
            <thead><tr><th>{pick(lang, 'Versement', 'Settlement')}</th><th>{pick(lang, 'Date', 'Date')}</th><th className="right">{pick(lang, 'Brut', 'Gross')}</th><th className="right">{pick(lang, 'Frais', 'Fees')}</th><th className="right">{pick(lang, 'Remb.', 'Refunds')}</th><th className="right">Net</th><th>{pick(lang, 'Base Clover', 'Clover basis')}</th><th>{pick(lang, 'État', 'Status')}</th></tr></thead>
            <tbody>{rows.map((r: SettlementRecord) => <tr key={r.settlementId}><td>{r.settlementId}</td><td>{r.settledAt}</td><td className="right">{money(r.grossCents, lang)}</td><td className="right">{money(r.feesCents, lang)}</td><td className="right">{money(r.refundsCents, lang)}</td><td className="right">{money(r.netCents, lang)}</td><td>{basis(r.grossBasis)}</td><td>{pick(lang, 'Paiements rapprochés', 'Payments matched')}</td></tr>)}</tbody>
          </table></div>
        )}
      </Card>
      <p className="muted small">{pick(lang, 'Le modèle exige les identifiants de paiements Clover. Les frais et ajustements proviennent du relevé; le dépôt bancaire doit être rapproché séparément. Ce module n’exécute aucun paiement et n’écrit rien chez Clover.', 'The template requires Clover payment IDs. Fees and adjustments are taken from the statement; the bank deposit must be reconciled separately. This module does not execute payments or write to Clover.')}</p>
    </>
  );
}


// ---- Premium: REW4RDS gift cards ----
async function GiftCards({ ctx, query }: { ctx: PageCtx; query?: Record<string, string> }) {
  const { lang, merchantId } = ctx;
  const { from, to } = period(query, 30);
  const [g, seen, r] = await Promise.all([giftSummary(merchantId!, from, to), giftEverSeen(merchantId!), rangeBooks(merchantId!, from, to, maxDays(ctx))]);
  const tender = r.ok ? r.days.reduce((x, d) => x + (d.received?.gift ?? 0), 0) : null;
  return (
    <>
      <PeriodForm lang={lang} from={from} to={to} action="/app/giftcards" />
      {!seen && <Banner tone="warn">{pick(lang, 'Aucun mouvement reçu de REW4RDS pour l’instant. Il faut REW4RDS installé et connecté à TAKATAK Food Hub, et 4CCOUNTING abonné aux événements des apps (voir DEPLOY).', 'No movement received from REW4RDS yet. REW4RDS must be installed and connected to TAKATAK Food Hub, and 4CCOUNTING subscribed to app events (see DEPLOY).')}</Banner>}
      <div className="grid">
        <Stat label={pick(lang, 'Cartes vendues', 'Cards sold')} value={money(g.issuedCents, lang)} />
        <Stat label={pick(lang, 'Rechargements', 'Reloads')} value={money(g.reloadedCents, lang)} />
        <Stat label={pick(lang, 'Échanges', 'Redemptions')} value={money(g.redeemedCents, lang)} />
        <Stat label={pick(lang, 'Variation du passif', 'Change in liability')} value={money(g.liabilityChangeCents, lang)} note={pick(lang, 'vendues + rechargées − échangées', 'sold + reloaded − redeemed')} />
      </div>
      <Card title={pick(lang, 'Contrôle avec la caisse Clover', 'Check against the Clover register')} icon="gift" sub={`${from} → ${to}`}>
        {tender === null ? <Banner tone="warn">{r.ok ? '' : r.error}</Banner> : (
          <table className="table"><tbody>
            <tr><td>{pick(lang, 'Paiements Clover avec le mode « Carte-cadeau REW4RDS »', 'Clover payments with the “REW4RDS gift card” tender')}</td><td className="right">{money(tender, lang)}</td></tr>
            <tr><td>{pick(lang, 'Échanges annoncés par REW4RDS', 'Redemptions reported by REW4RDS')}</td><td className="right">{money(g.redeemedCents, lang)}</td></tr>
            <tr><td><strong>{pick(lang, 'Écart', 'Gap')}</strong></td><td className="right"><strong>{money(tender - g.redeemedCents, lang)}</strong></td></tr>
          </tbody></table>
        )}
      </Card>
      <p className="muted small">{pick(lang,
        'Une carte vendue n’est pas une vente : c’est une somme due au détenteur (passif) jusqu’à son échange. Si les cartes sont vendues à la caisse Clover, leur montant figure dans vos ventes brutes du jour : votre comptable le reclasse au passif. REW4RDS n’envoie pas encore les rechargements ; ils s’ajouteront ici dès qu’il le fera. Le solde total dû aux détenteurs reste dans REW4RDS (seuls les mouvements reçus depuis la connexion sont ici).',
        'A card sold is not a sale: it is an amount owed to the holder (a liability) until redeemed. If cards are sold at the Clover register, their amount is in that day’s gross sales: your accountant reclassifies it to the liability. REW4RDS does not send reloads yet; they will appear here as soon as it does. The total balance owed to holders stays in REW4RDS (only movements received since connecting are here).')}</p>
    </>
  );
}

// ---- VIP: journal entries ----
async function JournalEntries({ ctx, query }: { ctx: PageCtx; query?: Record<string, string> }) {
  const { lang, merchantId } = ctx;
  const { from, to } = period(query, 7);
  const r = await rangeBooks(merchantId!, from, to, maxDays(ctx));
  const lines = r.ok ? journal(r.days) : [];
  const debit = lines.reduce((x, l) => x + l.debitCents, 0); const credit = lines.reduce((x, l) => x + l.creditCents, 0);
  return (
    <>
      <PeriodForm lang={lang} from={from} to={to} action="/app/journal" />
      {!r.ok ? <Banner tone="warn">{r.error}</Banner> : (
        <Card title={pick(lang, 'Écritures de la période', 'Entries for the period')} icon="archive" sub={`${from} → ${to}`}
          right={<a className="btn" href={`/api/reports/journal?from=${from}&to=${to}&lang=${lang}`}><Icon name="download" size={16} /> CSV</a>}>
          {!lines.length ? <Empty icon="archive">{pick(lang, 'Aucune vente sur la période.', 'No sale in the period.')}</Empty> : (
            <table className="table">
              <thead><tr><th>{pick(lang, 'Écriture', 'Entry')}</th><th>{pick(lang, 'Compte suggéré', 'Suggested account')}</th><th className="right">{pick(lang, 'Débit', 'Debit')}</th><th className="right">{pick(lang, 'Crédit', 'Credit')}</th></tr></thead>
              <tbody>{lines.map((l, i) => <tr key={i}><td>{l.entryId}</td><td>{ACCOUNTS[l.account][lang]}</td><td className="right">{l.debitCents ? money(l.debitCents, lang) : ''}</td><td className="right">{l.creditCents ? money(l.creditCents, lang) : ''}</td></tr>)}</tbody>
              <tfoot><tr><td colSpan={2}><strong>Total</strong></td><td className="right"><strong>{money(debit, lang)}</strong></td><td className="right"><strong>{money(credit, lang)}</strong></td></tr></tfoot>
            </table>
          )}
        </Card>
      )}
      <p className="muted small">{pick(lang,
        'Chaque jour = une écriture équilibrée au cent : au débit ce qui est entré (cartes, comptant, cartes-cadeaux REW4RDS, autres modes), au crédit les ventes nettes, la TPS, la TVQ, les autres taxes et les pourboires à remettre. Les noms de comptes sont des suggestions : votre comptable associe chaque clé (colonne account_key) à son propre plan comptable avant tout import. Les ventes des plateformes ne sont pas incluses.',
        'Each day = one entry balanced to the cent: debit what came in (cards, cash, REW4RDS gift cards, other tenders), credit net sales, GST, QST, other taxes and tips owed. Account names are suggestions: your accountant maps each key (account_key column) to their own chart of accounts before any import. Platform sales are not included.')}</p>
    </>
  );
}

// ---- VIP: anomalies ----
async function Anomalies({ ctx, query }: { ctx: PageCtx; query?: Record<string, string> }) {
  const { lang, merchantId } = ctx;
  const { from, to } = period(query, 31);
  const [r, g, seen] = await Promise.all([rangeBooks(merchantId!, from, to, maxDays(ctx)), giftSummary(merchantId!, from, to), giftEverSeen(merchantId!)]);
  const list = r.ok ? findAnomalies(r.days, { summary: g, seen }) : [];
  return (
    <>
      <PeriodForm lang={lang} from={from} to={to} action="/app/anomalies" />
      {!r.ok ? <Banner tone="warn">{r.error}</Banner> : (
        <Card title={pick(lang, 'Points à vérifier', 'Points to check')} icon="search" sub={`${from} → ${to}`}>
          {!list.length ? <Empty icon="check">{pick(lang, 'Rien d’anormal sur la période.', 'Nothing unusual in the period.')}</Empty> : (
            <table className="table">
              <thead><tr><th>{pick(lang, 'Jour', 'Day')}</th><th>{pick(lang, 'Constat', 'Finding')}</th></tr></thead>
              <tbody>{list.map((a, i) => <tr key={i}><td>{a.date ?? pick(lang, 'Période', 'Period')}</td><td><span className={`badge ${a.severity === 'stop' ? 'badge-stop' : 'badge-warn'}`}>{a.severity === 'stop' ? '!' : '•'}</span> {pick(lang, a.fr, a.en)}</td></tr>)}</tbody>
            </table>
          )}
        </Card>
      )}
      <p className="muted small">{pick(lang, 'Calculé à la demande, à partir de vos paiements Clover : rien n’est modifié ni envoyé.', 'Computed on demand from your Clover payments: nothing is changed or sent.')}</p>
    </>
  );
}

// ---- Loi 25: the merchant's data and rights ----
const COLLECTION_LABEL: Record<string, [string, string]> = {
  _merchants: ['Connexion Clover (jetons scellés, forfait)', 'Clover connection (sealed tokens, plan)'],
  audit: ['Journal des accès (qui a vu ou exporté quoi)', 'Access log (who viewed or exported what)'],
  devices: ['Appareils jumelés', 'Paired devices'],
  platform_orders: ['Commandes des plateformes (Food Hub)', 'Platform orders (Food Hub)'],
  settlements: ['Versements rapprochés', 'Reconciled settlements'],
  settlement_allocations: ['Paiements attribués aux versements', 'Payments allocated to settlements'],
  gift_movements: ['Mouvements de cartes-cadeaux REW4RDS', 'REW4RDS gift-card movements'],
};

async function Privacy({ ctx, query }: { ctx: PageCtx; query?: Record<string, string> }) {
  const { lang, merchantId } = ctx;
  const counts = await getStore().merchantCounts(merchantId!);
  const request = await getStore().getKv<{ requestedAt: string }>(`m:${merchantId}:privacy:erasure-request`);
  const legal = lang === 'en' ? [['/legal/privacy', 'Privacy policy'], ['/legal/terms', 'Terms of use']] : [['/legal/confidentialite', 'Politique de confidentialité'], ['/legal/conditions', 'Conditions d’utilisation']];
  return (
    <>
      {query?.error === 'confirm' && <Banner tone="stop">{pick(lang, 'Effacement annulé : l’identifiant marchand saisi ne correspond pas.', 'Erasure cancelled: the merchant ID typed does not match.')}</Banner>}
      <Card title={pick(lang, 'Personne responsable de la protection des renseignements personnels', 'Person in charge of the protection of personal information')} icon="shield">
        <p><strong>Pierre Lévesque</strong> — TAKATAK · <a href="mailto:takatak.ca@gmail.com">takatak.ca@gmail.com</a></p>
        <p className="muted small">{pick(lang, 'Pour toute demande d’accès, de rectification, d’effacement ou de retrait du consentement, ou toute plainte. Réponse dans les 30 jours (Loi 25, Québec).', 'For any request for access, correction, erasure or withdrawal of consent, or any complaint. Answer within 30 days (Law 25, Québec).')}</p>
        <p>{legal.map(([href, label], i) => <span key={href}>{i ? ' · ' : ''}<a href={href}>{label}</a></span>)}</p>
      </Card>
      <Card title={pick(lang, 'Ce que 4CCOUNTING garde pour vous', 'What 4CCOUNTING keeps for you')} icon="archive">
        <p className="muted small">{pick(lang, 'Vos paiements, taxes et remboursements sont lus en direct dans Clover à chaque affichage : les imports de versements gardent les montants et références nécessaires au rapprochement. 4CCOUNTING garde seulement ce qui suit. Aucun témoin publicitaire ni outil de suivi : seuls les témoins nécessaires (session, langue).', 'Your payments, taxes and refunds are read live from Clover on each view: settlement imports retain the amounts and references needed for reconciliation. 4CCOUNTING keeps only the following. No advertising cookie or tracker: only necessary cookies (session, language).')}</p>
        <table className="table"><tbody>
          {Object.entries(counts).sort().map(([k, n]) => <tr key={k}><td>{COLLECTION_LABEL[k] ? pick(lang, ...COLLECTION_LABEL[k]) : k}</td><td className="right">{n}</td></tr>)}
        </tbody></table>
        {ctx.can('account.export') && <p><a className="btn ghost" href="/api/account/export"><Icon name="download" size={16} /> {pick(lang, 'Exporter les enregistrements (JSON)', 'Export records (JSON)')}</a></p>}
      </Card>
      {ctx.roleVerified && ctx.role === 'owner' && ctx.can('privacy.erase') && (
        <Card title={pick(lang, 'Demander l’effacement des données du commerce', 'Request erasure of business data')} icon="lock">
          <p className="muted small">{pick(lang, 'Le responsable doit vérifier les obligations de conservation avant tout effacement. Pour le suivi de votre demande, écrivez à Pierre Lévesque à l’adresse ci-dessus.', 'The privacy officer must review record retention requirements before erasure. Contact Pierre Lévesque at the address above to follow up on your request.')}</p>
          {request ? <p role="status">{pick(lang, 'Demande enregistrée le', 'Request recorded on')} {request.requestedAt.slice(0, 10)}.</p> : <form method="post" action="/api/privacy/erase" className="row">
            <div className="field"><label htmlFor="confirm">{pick(lang, `Tapez l’identifiant marchand ${merchantId} pour confirmer`, `Type the merchant ID ${merchantId} to confirm`)}</label><input id="confirm" name="confirm" autoComplete="off" required /></div>
            <button type="submit" className="ghost" style={{ borderColor: 'var(--stop)', color: 'var(--stop)' }}>{pick(lang, 'Enregistrer la demande', 'Record request')}</button>
          </form>}
        </Card>
      )}
    </>
  );
}
