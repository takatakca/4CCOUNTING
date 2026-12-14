# 4CCOUNTING — État du projet

**Mis à jour :** 2026-12-14 08:11 HNE — succession GPT-6.2 @ Chat
**Branche / PR :** `feat/4ccounting-cash-events-read-20261214` → [PR #17](https://github.com/takatakca/4CCOUNTING/pull/17) (draft, non fusionnée); PR #16 reste la validation cumulative précédente. `main` = `ce8689e67e717af883539d998ef2253170d2a3a4`. Fusion : Matt seulement.

## En une phrase

Le code est complet pour Base, Premium (sauf ST4FF et multi-succursales) et VIP, vérifié en CI et en production locale
sur PostgreSQL ; **l'app n'est pas encore en ligne** : `4ccounting.on2go.ca` n'existe pas dans le DNS.

## Vérifié

| Quoi | Résultat | Où / quand |
|---|---|---|
| TypeScript, 89 tests (dont PostgreSQL), build de production | réussis | CI PR #8 (`verify` vert sur 395311e) et local 2026-12-11 avec PostgreSQL 16.15 |
| Serveur de production (standalone) + PostgreSQL | `/api/health` 200, `storageMode: postgres`, commit `395311e` | local, 2026-12-11 |
| Pages légales FR/EN (`/legal/confidentialite`, `/conditions`, `/privacy`, `/terms`) | 200, Pierre Lévesque nommé, liens en bas de l'accueil | local, 2026-12-11 |
| Routes protégées (journal, versements, effacement) sans session | 401 | local, 2026-12-11 |
| Page inconnue | 404 | local, 2026-12-11 |
| `npm audit` | 0 avis (Next 16.4.6) | session Codex 2026-12-10 |
| **En ligne** `https://4ccounting.on2go.ca` | **NXDOMAIN confirmé** : Google et Cloudflare status 3 pour A/AAAA/CNAME; 0/12 HTTPS, aucun statut HTTP applicatif ni SHA | sonde publique 2026-12-14 08:11:14 HNE, [run 49279665255 tentative 2](https://github.com/takatakca/4CCOUNTING/actions/runs/49279665255) |
| Food Hub en ligne (même domaine) | `/api/health` `ok: true` | 2026-12-12 03:27 UTC |

## Candidat de code — 14 décembre 2026

- Branche `feat/4ccounting-cash-events-read-20261214` : journal Premium des événements Clover `cash_events`, en lecture seule. Les montants signés (cents Clover, affichés en CAD) et les horodatages sont présentés sans agrégation; ils ne sont pas ajoutés aux ventes, aux taxes, au rapprochement ni au journal comptable. [Clover documente les montants monétaires de l'API en cents](https://docs.clover.com/dev/docs/managing-items-item-groups).
- Source Clover : endpoint officiel `GET /v3/merchants/{mId}/cash_events`; la clé de webhook `CA` (cash adjustments) est associée à `Read merchant`. `config/app.config.json` indique déjà `Merchant R` et l'abonnement `CA`; aucune permission d'écriture ou modification de portail n'est demandée.
- Pagination, limite explicite à 10 000 événements, validation fail-closed des montants/horodatages, filtrage sur les jours Montréal et sélection minimale des champs employés/appareils.
- PR [#17](https://github.com/takatakca/4CCOUNTING/pull/17), draft, non fusionnée. Head courant `a30287d9ee80e2ca4ed157b686f5858d75add59d`; CI run `49293968308` encore queued. Le head antérieur `a8e1d076` a passé typecheck, 93 tests/9 fichiers (dont 4 cash-events) et build, run `49292420172`; la modification finale ajoute le User-Agent Clover requis et son assertion de test, donc attend encore la CI de la tête courante. Non déployé et non certifié LIVE. Sonde fraîche à 08:11 HNE : Google/Cloudflare NXDOMAIN, 0/12 HTTPS. L'opérateur autorisé doit rétablir DNS/Coolify; permission effective par marchand et recette Clover restent à vérifier ensuite.

## Fonctions

- **Base** : livre du jour (ventes nettes, TPS/TVQ, autres taxes, pourboires, remboursements, modes), rapports ≤ 31 j,
  export CSV, ventes des plateformes (Food Hub).
- **Premium** : rapprochement des versements (import CSV vérifié dans Clover, tout-ou-rien, atomique en PostgreSQL),
  cartes-cadeaux REW4RDS (passif, écart avec la caisse). Événements de caisse : candidat read-only PR #17, non fusionné/non LIVE. **Pas encore** : coûts ST4FF, multi-succursales.
- **VIP** : historique 400 j, écritures de journal équilibrées (CSV), anomalies.
- **Loi 25** : écran « Vos données », responsable Pierre Lévesque, export JSON, demande d'effacement du propriétaire
  vérifié examinée par le responsable (conservation comptable), textes légaux FR/EN, aucun traceur.

Suite : `docs/TASK_QUEUE.md` · reprise : `docs/AGENT_HANDOFF.md` · mise en ligne : `docs/DEPLOYMENT.md` → `DEPLOY.md`.
