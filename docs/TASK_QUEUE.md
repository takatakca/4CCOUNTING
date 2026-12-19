# 4CCOUNTING — File des tâches

**Suivi du 12 décembre 2026**

La [PR #8](https://github.com/takatakca/4CCOUNTING/pull/8) intègre les travaux des PR #6 et #7.
Fusion sur `main` au SHA `ce8689e67e717af883539d998ef2253170d2a3a4`.
La [CI après fusion](https://github.com/takatakca/4CCOUNTING/actions/runs/49016533478) a réussi.
La production reste à vérifier. Google et Cloudflare renvoient NXDOMAIN. La passerelle renvoie HTTP 503
sur la racine et la santé. Aucun JSON ni SHA public disponible. Coolify affiche la page de connexion.

## Mise en production et validations en attente

1. **Déploiement** — retrouver dans une session Coolify authentifiée la cible existante liée à ce dépôt et à `main`. Ne pas créer une cible de remplacement.
2. **DNS** : créer `4ccounting.on2go.ca` (A ou CNAME vers le serveur Coolify) — aujourd'hui NXDOMAIN.
3. **Coolify** : app `takatakca/4CCOUNTING` (`main`) + PostgreSQL 16, variables de `DEPLOY.md` § 5.1, puis vérifier
   `/api/health` → `ok`, `storageMode: postgres`, `missing: []`, `commit` = SHA fusionné. Tester et documenter la restauration isolée de la sauvegarde de production.
4. **Clover** : statut de la soumission du 10 novembre (approbation à confirmer), URL du site, webhooks, plans
   Base/Premium/VIP, 4 adresses légales dans la fiche.
5. **Food Hub** : `FOODHUB_SUITE_4CCOUNTING_EVENTS=order.created,order.status_changed,app.event` (cartes-cadeaux REW4RDS).
6. **Recette** sur un marchand réel autorisé (jamais `RNVTBYMCKXEJ1`) : OAuth, webhook, livre du jour, import d'un relevé,
   écritures VIP, anomalies, « Vos données ».
7. **Relire** les textes légaux (`docs/legal/`) et laisser l’examen des demandes d’effacement à Pierre Lévesque (§ 6 de la spécification).
8. **Comptable** : valider les clés de comptes des écritures (`lib/domain/journal.ts`) avant tout import réel.

## Code — bloqué par une décision ou une autre app

- **Coûts ST4FF** : ST4FF n'émet aucun événement de main-d'œuvre (`main` du 2026-12-11). Proposition de contrat :
  `st4ff.labour_day` `{ merchantId, date, hours, costCents }` via Food Hub — à décider côté ST4FF.
- **REW4RDS — rechargements** : `reloadCard` n'émet rien ; 4CCOUNTING accepte déjà `rew4rd.card_reloaded` (même forme).
- **Multi-succursales consolidé** : il faut une règle « quels marchands Clover forment une entreprise » (Food Hub ou réglage) — décision Matt.
- **Événements de caisse (Premium)** — la [référence Clover](https://docs.clover.com/dev/reference/cashgetallcashevents)
  documente `GET /v3/merchants/{mId}/cash_events` et le filtre `timestamp`. Confirmer la permission
  de lecture requise pour cette app avant toute intégration.

## Kit commun (9 apps à la fois — règle AGENTS.md)

Directives du 2026-12-06 pour tous les sites, à porter dans le kit identique des 9 apps d'un seul coup, pas dans une
seule : sélecteur **FR/EN/ES** toujours visible (le kit n'a que FR/EN), **bulle d'aide** discrète en bas à droite,
**pop-up d'inscription** avec le rabais nouveau client des notes (aucun montant pour 4CCOUNTING dans les notes : ne rien
inventer ; l'inscription se fait par le Clover App Market). La partie Loi 25 propre à l'app est faite.

## PR #17 — événements de caisse Clover (2026-12-14/15)

- Journal Premium `cash_events` en lecture seule intégré par la PR #17 : ID Clover string obligatoire (1–128 caractères), type non vide (≤40), plage Montréal, unicité des IDs et aucun rapport partiel en cas d'événement invalide.
- La permission réellement accordée par marchand et la recette Clover restent à confirmer après identification de la ressource Coolify existante et rétablissement du DNS. LIVE NO-GO tant que TLS, `/api/health`, SHA servi et PostgreSQL ne sont pas vérifiés.

## Connu, non bloquant

- Sur la branche de correction, le rapport utilise [les remboursements Clover](https://docs.clover.com/dev/reference/paygetrefunds-3)
  par `createdTime` et les paiements par date de vente. Vérifier après livraison, en lecture seule, un remboursement
  antérieur déjà enregistré sur une journée sans vente. Comparer les montants et le mode de paiement au rapport Clover,
  au CSV et au journal. Les modes non reconnus restent dans « autres ». Un refus de lecture bloque le rapport.
- Une plage de plus de 400 jours en VIP ou 31 jours autrement est rejetée en entier sur cette branche.
- La taxe des remboursements réduit les ventes nettes, pas la TPS/TVQ à payer (à décider avec le comptable).
