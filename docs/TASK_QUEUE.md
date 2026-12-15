# 4CCOUNTING — File des tâches

**Mis à jour :** 15 décembre 2026. Synthèse des PR #9 à #14 et #17 sur la base ce8689e6. Seul Matt fusionne sur main.

## Propriétaire / opérateur — priorité bloquante

1. **DNS / Coolify** : identifier la ressource Coolify EXISTANTE qui pointe exactement vers `takatakca/4CCOUNTING`, confirmer branche `main`, port 3000, domaine et cible réelle. Ne pas créer de ressource ou de base en double, ne pas deviner l’IP. Rétablir ensuite le DNS `4ccounting.on2go.ca` avec la cible confirmée.
   - [Sonde du 15 décembre à 02 h 24 HNE](https://github.com/takatakca/4CCOUNTING/actions/runs/49487626034/job/152346139684) — Google et Cloudflare ont chacun renvoyé NXDOMAIN pour A, AAAA et CNAME. Aucun statut HTTP applicatif sur les douze routes. La session Coolify connectée était inaccessible. Production non certifiée.
2. **Après rétablissement DNS** : vérifier A/AAAA/CNAME chez deux résolveurs, TLS, puis `/api/health` → `ok: true`, `storageMode: postgres`, `missing: []`, identité `4ccounting`, SHA servi exactement égal au `main` effectivement déployé. Tester les 12 routes du vérificateur de livraison quand le script correspondant sera intégré à la livraison autorisée.
3. **PostgreSQL / Coolify** : confirmer la base persistante existante, la sauvegarde et une restauration isolée. Vérifier la présence des variables requises sans afficher leurs valeurs; préserver `TOKEN_ENCRYPTION_KEY` et les données existantes.
4. **Clover** : confirmer le statut App Market, les permissions réellement accordées, OAuth, webhooks O/P/CA/A, plans Base/Premium/VIP et les quatre URL légales.
5. **Food Hub** : confirmer `FOODHUB_SUITE_4CCOUNTING_EVENTS=order.created,order.status_changed,app.event` et les reçus d’événements.
6. **Recette** sur un marchand réel autorisé (jamais `RNVTBYMCKXEJ1`) : OAuth, webhook, livre du jour, import de relevé, écritures VIP, anomalies et « Vos données ». Aucun achat ni remboursement réel.
7. **Comptable / légal** : faire valider les clés de comptes, le traitement fiscal des remboursements et la politique de conservation/effacement avant toute utilisation comptable réelle.

## Code — PR et décisions encore ouvertes

- **#9** [0a6735f1](https://github.com/takatakca/4CCOUNTING/actions/runs/49487686294) — 121/121 tests. La branche inclut désormais les 21 contrôles d’intégrité des montants et des exports du brouillon. Vérifier les arrondis avec le comptable.
- **#10 à #14** — totaux, import CSV, déduplication, événements Suite et vérification publique. CI individuelles réussies. Relire les versions effectivement retenues avant intégration.
- **#17** [07b8ed34](https://github.com/takatakca/4CCOUNTING/actions/runs/49487481233) — 109/109 tests. Vérifier les droits de lecture réels du journal de caisse Premium. Les lectures de test sont simulées.
- **#16** [cdd278f8](https://github.com/takatakca/4CCOUNTING/actions/runs/49487626008) — validation isolée uniquement, jamais de fusion ou de déploiement de ce brouillon. 209/209 tests, 14/14 contrôles du vérificateur, 50/50 contrôles du serveur et de la restauration sur PostgreSQL 16.16. Voir [le dossier de validation](LIVE-CERTIFICATION.md).
- **Après intégration autorisée** — actualiser ces statuts, vérifier le SHA de main et sa CI. Relire les textes de docs/legal et transmettre les demandes d’effacement à Pierre Lévesque pour examen.
- **Coûts ST4FF** : ST4FF n’émet aucun événement de main-d’œuvre (`main` du 2026-12-11). Proposition de contrat : `st4ff.labour_day` `{ merchantId, date, hours, costCents }` via Food Hub — décision et livraison côté ST4FF nécessaires.
- **REW4RDS — rechargements** : `reloadCard` n’émet rien; 4CCOUNTING accepte déjà `rew4rd.card_reloaded` (même forme). Il faut un événement source côté REW4RDS.
- **Multi-succursales consolidé** : il faut une règle « quels marchands Clover forment une entreprise » (Food Hub ou réglage) — décision propriétaire nécessaire.
- **Événements de caisse (Premium)** : [GET /v3/merchants/{mId}/cash_events](https://docs.clover.com/dev/reference/cashgetallcashevents) expose `type`, `amountChange`, `timestamp`, `note`, `employee` et `device`; `filter` accepte `timestamp`, `expand` accepte `employee,device`. Clover exige un User-Agent au format produit/version/commentaire. La pagination Clover permet `limit`/`offset` jusqu’à 1 000 par requête ([documentation](https://docs.clover.com/dev/docs/paginating-elements)). L’implémentation reste read-only et distincte des ventes, taxes et écritures comptables; la permission effective par marchand reste à confirmer après rétablissement DNS/Coolify.

## Kit commun (9 apps à la fois — règle AGENTS.md)

Directives du 2026-12-06 pour tous les sites, à porter dans le kit identique des 9 apps d'un seul coup, pas dans une
seule : sélecteur **FR/EN/ES** toujours visible (le kit n'a que FR/EN), **bulle d'aide** discrète en bas à droite,
**pop-up d'inscription** avec le rabais nouveau client des notes (aucun montant pour 4CCOUNTING dans les notes : ne rien
inventer ; l'inscription se fait par le Clover App Market). La partie Loi 25 propre à l'app est faite.

## Recette des remboursements

- Sur la branche de correction, le rapport utilise [les remboursements Clover](https://docs.clover.com/dev/reference/paygetrefunds-3)
  par `createdTime` et les paiements par date de vente. Vérifier après livraison, en lecture seule, un remboursement
  antérieur déjà enregistré sur une journée sans vente. Comparer les montants et le mode de paiement au rapport Clover,
  au CSV et au journal. Les modes non reconnus restent dans « autres ». Un refus de lecture bloque le rapport.
- Une plage de plus de 400 jours en VIP ou 31 jours autrement est rejetée en entier sur cette branche.
- La taxe des remboursements réduit les ventes nettes, pas la TPS/TVQ à payer (à décider avec le comptable).
