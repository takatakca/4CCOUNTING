// 4CCOUNTING's side of the shared shell: hooks, menu sections, authorized actions, device kinds, what each plan adds.
// Food Hub's platform orders are kept for the "platform sales" section (Clover payments are read live).
import type { AppHooks } from '../hooks';
import type { AppAction, AppSection, DeviceKind, TierFeatures } from '../nav';
import { recordPlatformOrder } from './books';
import { recordGiftEvent } from './giftcards';

export const hooks: AppHooks = {
  async onSuiteEvent(e) {
    if (e.type === 'order.created' || e.type === 'order.status_changed') {
      const order = e.data?.order;
      if (order?.cloverMerchantId && order?.orderId && !await recordPlatformOrder(order, e)) {
        // A missing original order can arrive later. Let the Suite retry instead of marking this delivery complete.
        throw new Error('Incomplete platform order.');
      }
    } else if (e.type === 'app.event') await recordGiftEvent(e); // REW4RDS gift-card movements (Premium screen)
  },
};

export const sections: AppSection[] = [
  { slug: '', fr: 'Vue d’ensemble', en: 'Overview', icon: 'chart', view: 'books.view', hintFr: 'Vos 7 derniers jours : ventes nettes, TPS, TVQ, pourboires.', hintEn: 'Your last 7 days: net sales, GST, QST, tips.' },
  { slug: 'books', fr: 'Livres', en: 'Books', icon: 'book', hub: true, view: 'books.view', hintFr: 'Journal des ventes, taxes, plateformes et exports.', hintEn: 'Sales journal, taxes, platforms and exports.' },
  { slug: 'days', parent: 'books', fr: 'Journal des ventes', en: 'Sales journal', icon: 'list', view: 'books.view', hintFr: 'Une ligne par jour, pour la période de votre choix.', hintEn: 'One line per day, for the period you choose.' },
  { slug: 'taxes', parent: 'books', fr: 'TPS et TVQ', en: 'GST and QST', icon: 'tax', view: 'books.view', hintFr: 'Taxes perçues par mois, prêtes pour vos remises.', hintEn: 'Taxes collected per month, ready for your remittances.' },
  { slug: 'platforms', parent: 'books', fr: 'Plateformes', en: 'Platforms', icon: 'truck', view: 'books.view', hintFr: 'Uber Eats, DoorDash, Skip… reçus de Food Hub, à part de Clover.', hintEn: 'Uber Eats, DoorDash, Skip… from Food Hub, apart from Clover.' },
  { slug: 'cash-events', parent: 'books', fr: 'Événements de caisse', en: 'Cash events', icon: 'bank', tier: 'premium', view: 'books.view', hintFr: 'Journal Clover en lecture seule : ajouts, retraits, ouvertures et ajustements.', hintEn: 'Read-only Clover log: loads, unloads, drawer opens and adjustments.' },
  { slug: 'settlements', parent: 'books', fr: 'Rapprochement des versements', en: 'Settlement reconciliation', icon: 'bank', tier: 'premium', view: 'reconciliation.view', hintFr: 'Importez les relevés et rapprochez chaque versement aux paiements Clover.', hintEn: 'Import settlement statements and match each payout to Clover payments.' },
  { slug: 'giftcards', parent: 'books', fr: 'Cartes-cadeaux REW4RDS', en: 'REW4RDS gift cards', icon: 'gift', tier: 'premium', view: 'books.view', hintFr: 'Cartes vendues, rechargées et échangées : ce que vous devez aux détenteurs.', hintEn: 'Cards sold, reloaded and redeemed: what you owe cardholders.' },
  { slug: 'journal', parent: 'books', fr: 'Écritures de journal', en: 'Journal entries', icon: 'archive', tier: 'vip', view: 'journal.export', hintFr: 'Une écriture équilibrée par jour, prête à importer dans votre logiciel comptable.', hintEn: 'One balanced entry per day, ready to import into your accounting software.' },
  { slug: 'anomalies', parent: 'books', fr: 'Anomalies', en: 'Anomalies', icon: 'search', tier: 'vip', view: 'books.view', hintFr: 'Taxes estimées, remboursements élevés, modes inconnus, écarts cartes-cadeaux.', hintEn: 'Estimated taxes, high refunds, unknown tenders, gift-card gaps.' },
  { slug: 'export', parent: 'books', fr: 'Exports', en: 'Exports', icon: 'download', view: 'books.export', hintFr: 'Fichier CSV pour votre comptable.', hintEn: 'CSV file for your accountant.' },
  { slug: 'privacy', fr: 'Vos données (Loi 25)', en: 'Your data (Law 25)', icon: 'lock', view: 'privacy.view', hintFr: 'Ce que 4CCOUNTING garde, la personne responsable, vos droits : accès, rectification, effacement.', hintEn: 'What 4CCOUNTING keeps, the person in charge, your rights: access, correction, erasure.' },
];

export const actions: AppAction[] = [
  { key: 'books.view', fr: 'Voir les livres (ventes, taxes, pourboires)', en: 'See the books (sales, taxes, tips)', min: 'manager' },
  { key: 'books.export', fr: 'Exporter les livres en CSV', en: 'Export the books as CSV', min: 'manager' },
  { key: 'reconciliation.view', fr: 'Voir les rapprochements de versements', en: 'View settlement reconciliations', min: 'manager' },
  { key: 'reconciliation.import', fr: 'Importer les relevés de versements', en: 'Import settlement statements', min: 'manager' },
  { key: 'journal.export', fr: 'Exporter les écritures de journal', en: 'Export journal entries', min: 'manager' },
  { key: 'privacy.view', fr: 'Voir les données gardées et les droits (Loi 25)', en: 'See the data kept and the rights (Law 25)', min: 'manager' },
  { key: 'privacy.erase', fr: 'Demander l’effacement des données du commerce', en: 'Request erasure of business data', min: 'owner' },
];

export const deviceKinds: DeviceKind[] = [];

export const tierFeatures: TierFeatures = {
  base: [
    ['Livres du jour depuis les paiements Clover', 'Daily books from Clover payments'],
    ['TPS et TVQ séparées, pourboires, remboursements, modes de paiement', 'GST and QST split, tips, refunds, tenders'],
    ['Export CSV jusqu’à 31 jours', 'CSV export up to 31 days'],
    ['Ventes des plateformes à part, avec Food Hub', 'Platform sales apart, with Food Hub'],
  ],
  premium: [
    ['Rapprochement des versements Clover par relevé et identifiants de paiement', 'Clover settlement reconciliation by statement and payment IDs'],
    ['Passif cartes-cadeaux REW4RDS : vendues, rechargées, échangées, écart avec la caisse', 'REW4RDS gift-card liability: sold, reloaded, redeemed, gap with the register'],
    ['Journal des événements de caisse Clover en lecture seule, distinct des livres et du rapprochement', 'Read-only Clover cash event log, separate from sales books and settlement reconciliation'],
    ['Bientôt : coûts de main-d’œuvre ST4FF', 'Coming: ST4FF labour costs'],
  ],
  vip: [
    ['Historique sur toute période (jusqu’à 400 jours par rapport)', 'History over any period (up to 400 days per report)'],
    ['Écritures de journal équilibrées, prêtes à importer', 'Balanced journal entries, ready to import'],
    ['Anomalies signalées : taxes estimées, remboursements élevés, modes inconnus, écarts', 'Anomalies flagged: estimated taxes, high refunds, unknown tenders, gaps'],
  ],
};
