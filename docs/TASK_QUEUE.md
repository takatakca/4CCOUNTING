# 4CCOUNTING — File des tâches

**Mis à jour :** 2026-12-14 09:06 HNE — succession GPT-6.2 @ Chat. Ordre = priorité.

## Propriétaire / opérateur — priorité bloquante

1. **DNS / Coolify** : identifier la ressource Coolify EXISTANTE qui pointe exactement vers `takatakca/4CCOUNTING`, confirmer branche `main`, port 3000, domaine et cible réelle. Ne pas créer de ressource ou de base en double, ne pas deviner l’IP. Rétablir ensuite le DNS `4ccounting.on2go.ca` avec la cible confirmée.
   - Dernière preuve publique indépendante : run [49279665255](https://github.com/takatakca/4CCOUNTING/actions/runs/49279665255), relancé, observation 2026-12-14 08:59:43 HNE, tentative 3 : Google et Cloudflare HTTP 200, status 3 NXDOMAIN pour A/AAAA/CNAME; 0/12 HTTPS, aucun HTTP applicatif ni SHA.
   - Contrôle local 08:48 HNE : `getent` et `curl` ne résolvent pas le domaine; `dns.google` et `cloudflare-dns.com` ne sont pas résolus non plus. Ce contrôle ne constitue pas une nouvelle preuve NXDOMAIN.
2. **Après rétablissement DNS** : vérifier A/AAAA/CNAME chez deux résolveurs, TLS, puis `/api/health` → `ok: true`, `storageMode: postgres`, `missing: []`, identité `4ccounting`, SHA servi exactement égal au `main` effectivement déployé. Tester les 12 routes du vérificateur de livraison quand le script correspondant sera intégré à la livraison autorisée.
3. **PostgreSQL / Coolify** : confirmer la base persistante existante, la sauvegarde et une restauration isolée. Vérifier la présence des variables requises sans afficher leurs valeurs; préserver `TOKEN_ENCRYPTION_KEY` et les données existantes.
4. **Clover** : confirmer le statut App Market, les permissions réellement accordées, OAuth, webhooks O/P/CA/A, plans Base/Premium/VIP et les quatre URL légales.
5. **Food Hub** : confirmer `FOODHUB_SUITE_4CCOUNTING_EVENTS=order.created,order.status_changed,app.event` et les reçus d’événements.
6. **Recette** sur un marchand réel autorisé (jamais `RNVTBYMCKXEJ1`) : OAuth, webhook, livre du jour, import de relevé, écritures VIP, anomalies et « Vos données ». Aucun achat ni remboursement réel.
7. **Comptable / légal** : faire valider les clés de comptes, le traitement fiscal des remboursements et la politique de conservation/effacement avant toute utilisation comptable réelle.

## Code — PR et décisions encore ouvertes

- **PR #9–#14** : six PR originales toujours ouvertes; leurs CI individuelles sont vertes. Les correctifs ne sont pas dans `main` tant qu’ils ne sont pas fusionnés.
- **PR #16** : candidat cumulatif de validation uniquement, explicitement brouillon et non livrable. CI [49279665248](https://github.com/takatakca/4CCOUNTING/actions/runs/49279665248) SUCCESS : 189/189 tests applicatifs, 14/14 tests du vérificateur et 50/50 contrôles serveur compilé/restauration synthétique; PostgreSQL 16.16, TypeScript et build. Ne pas fusionner ni déployer cette PR.
- **PR #17** : journal Premium `cash_events` en lecture seule. Dernier commit code/test `41a6f08506144b376d690e4c735b5a10a8f3e27e`; CI [49304457323](https://github.com/takatakca/4CCOUNTING/actions/runs/49304457323) SUCCESS : 97/97 tests sur 9 fichiers (8 cash-events), TypeScript, PostgreSQL 16.16 et build. ID Clover string obligatoire (1–128 caractères), type non vide (≤40), événements hors période et doublons refusés sans rapport partiel. PR prête pour revue, non fusionnée/non LIVE.
- **Main** : `ce8689e67e717af883539d998ef2253170d2a3a4`; aucun des correctifs #9–#17 n’est donc prouvé en production.
- **Coûts ST4FF** : ST4FF n’émet aucun événement de main-d’œuvre (`main` du 2026-12-11). Proposition de contrat : `st4ff.labour_day` `{ merchantId, date, hours, costCents }` via Food Hub — décision et livraison côté ST4FF nécessaires.
- **REW4RDS — rechargements** : `reloadCard` n’émet rien; 4CCOUNTING accepte déjà `rew4rd.card_reloaded` (même forme). Il faut un événement source côté REW4RDS.
- **Multi-succursales consolidé** : il faut une règle « quels marchands Clover forment une entreprise » (Food Hub ou réglage) — décision propriétaire nécessaire.
- **Événements de caisse (Premium)** : [GET /v3/merchants/{mId}/cash_events](https://docs.clover.com/dev/reference/cashgetallcashevents) expose `type`, `amountChange`, `timestamp`, `note`, `employee` et `device`; `filter` accepte `timestamp`, `expand` accepte `employee,device`. Clover exige un User-Agent au format produit/version/commentaire. La pagination Clover permet `limit`/`offset` jusqu’à 1 000 par requête ([documentation](https://docs.clover.com/dev/docs/paginating-elements)). L’implémentation reste read-only et distincte des ventes, taxes et écritures comptables; la permission effective par marchand reste à confirmer après rétablissement DNS/Coolify.

## Kit commun (9 apps à la fois — règle AGENTS.md)

Directives du 2026-12-06 pour tous les sites, à porter dans le kit identique des 9 apps d'un seul coup, pas dans une
seule : sélecteur **FR/EN/ES** toujours visible (le kit n'a que FR/EN), **bulle d'aide** discrète en bas à droite,
**pop-up d'inscription** avec le rabais nouveau client des notes (aucun montant pour 4CCOUNTING dans les notes : ne rien
inventer ; l'inscription se fait par le Clover App Market). La partie Loi 25 propre à l'app est faite.

## Connu, non bloquant

- Le correctif de date des remboursements est dans la PR #9, pas encore dans `main`; la limite reste donc présente sur le code actuellement fusionné. Le traitement fiscal des remboursements reste une décision du comptable.
- La taxe des remboursements réduit les ventes nettes, pas la TPS/TVQ à payer (à décider avec le comptable).
