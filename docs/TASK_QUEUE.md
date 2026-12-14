# 4CCOUNTING — File des tâches

**Mis à jour :** 2026-12-14 08:11 HNE — succession GPT-6.2 @ Chat. Ordre = priorité.

## Matt (rien ne se fait sans lui)

1. **Fusionner la PR #8** (elle fusionne #7 et #6).
2. **DNS / Coolify** : identifier la ressource Coolify existante exacte et confirmer sa cible, puis corriger l'enregistrement A/CNAME de `4ccounting.on2go.ca` sans créer de doublon ni deviner l'adresse. Sonde fraîche 2026-12-14 08:11:14 HNE : Google et Cloudflare HTTP 200, status 3 NXDOMAIN pour A/AAAA/CNAME; 0/12 HTTPS (URLError). Preuve : [run 49279665255, tentative 2](https://github.com/takatakca/4CCOUNTING/actions/runs/49279665255).
3. **Coolify** : app `takatakca/4CCOUNTING` (`main`) + PostgreSQL 16, variables de `DEPLOY.md` § 5.1, puis vérifier
   `/api/health` → `ok`, `storageMode: postgres`, `missing: []`, `commit` = SHA fusionné. Sauvegarde/restauration testées.
4. **Clover** : statut de la soumission du 10 novembre (approbation à confirmer), URL du site, webhooks, plans
   Base/Premium/VIP, 4 adresses légales dans la fiche.
5. **Food Hub** : `FOODHUB_SUITE_4CCOUNTING_EVENTS=order.created,order.status_changed,app.event` (cartes-cadeaux REW4RDS).
6. **Recette** sur un marchand réel autorisé (jamais `RNVTBYMCKXEJ1`) : OAuth, webhook, livre du jour, import d'un relevé,
   écritures VIP, anomalies, « Vos données ».
7. **Relire** les textes légaux (`docs/legal/`) et décider la politique d'effacement après examen (§ 6 de la spécification).
8. **Comptable** : valider les clés de comptes des écritures (`lib/domain/journal.ts`) avant tout import réel.

## Code — bloqué par une décision ou une autre app

- **Coûts ST4FF** : ST4FF n'émet aucun événement de main-d'œuvre (`main` du 2026-12-11). Proposition de contrat :
  `st4ff.labour_day` `{ merchantId, date, hours, costCents }` via Food Hub — à décider côté ST4FF.
- **REW4RDS — rechargements** : `reloadCard` n'émet rien ; 4CCOUNTING accepte déjà `rew4rd.card_reloaded` (même forme).
- **Multi-succursales consolidé** : il faut une règle « quels marchands Clover forment une entreprise » (Food Hub ou réglage) — décision Matt.
- **Événements de caisse (Premium)** : documentation officielle confirmée — [GET /v3/merchants/{mId}/cash_events](https://docs.clover.com/dev/reference/cashgetallcashevents) expose `type`, `amountChange`, `timestamp`, `note`, `employee` et `device`; filtre `timestamp`, expansion `employee,device`. Clover documente les montants monétaires de l'API en cents ([référence](https://docs.clover.com/dev/docs/managing-items-item-groups)). La [clé webhook CA](https://docs.clover.com/dev/docs/webhooks) correspond aux ajustements de caisse et demande `Read merchant`; cette app demande déjà `Merchant R` et s'abonne à `CA`. Implémentation read-only sur la branche `feat/4ccounting-cash-events-read-20261214`, PR [#17](https://github.com/takatakca/4CCOUNTING/pull/17); aucune écriture Clover ni intégration au journal comptable. Head courant `a30287d9`, CI run `49293968308` encore en file; le head précédent `a8e1d076` a passé typecheck, 93 tests/9 fichiers et build (run `49292420172`). La permission réellement accordée par marchand reste à confirmer après rétablissement DNS/Coolify.

## Kit commun (9 apps à la fois — règle AGENTS.md)

Directives du 2026-12-06 pour tous les sites, à porter dans le kit identique des 9 apps d'un seul coup, pas dans une
seule : sélecteur **FR/EN/ES** toujours visible (le kit n'a que FR/EN), **bulle d'aide** discrète en bas à droite,
**pop-up d'inscription** avec le rabais nouveau client des notes (aucun montant pour 4CCOUNTING dans les notes : ne rien
inventer ; l'inscription se fait par le Clover App Market). La partie Loi 25 propre à l'app est faite.

## Connu, non bloquant

- Un remboursement fait un autre jour que la vente n'apparaît dans aucun livre du jour (lecture par date de paiement).
- La taxe des remboursements réduit les ventes nettes, pas la TPS/TVQ à payer (à décider avec le comptable).
