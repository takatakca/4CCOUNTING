# 4CCOUNTING — État du projet

**Mis à jour :** 2026-12-11 (UTC 2026-12-12 03:30) — signé Taktak (Claude)
**Branche / PR :** `taktak/4ccounting-finalisation-2026-12-07` → PR #8 (contient #7 et #6). Fusion : Matt seulement.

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
| **En ligne** `https://4ccounting.on2go.ca` | **NXDOMAIN** (aucun enregistrement DNS) | DNS Google, 2026-12-12 03:28 UTC |
| Food Hub en ligne (même domaine) | `/api/health` `ok: true` | 2026-12-12 03:27 UTC |

## Fonctions

- **Base** : livre du jour (ventes nettes, TPS/TVQ, autres taxes, pourboires, remboursements, modes), rapports ≤ 31 j,
  export CSV, ventes des plateformes (Food Hub).
- **Premium** : rapprochement des versements (import CSV vérifié dans Clover, tout-ou-rien, atomique en PostgreSQL),
  cartes-cadeaux REW4RDS (passif, écart avec la caisse). **Pas encore** : coûts ST4FF, multi-succursales, événements de caisse.
- **VIP** : historique 400 j, écritures de journal équilibrées (CSV), anomalies.
- **Loi 25** : écran « Vos données », responsable Pierre Lévesque, export JSON, demande d'effacement du propriétaire
  vérifié examinée par le responsable (conservation comptable), textes légaux FR/EN, aucun traceur.

Suite : `docs/TASK_QUEUE.md` · reprise : `docs/AGENT_HANDOFF.md` · mise en ligne : `docs/DEPLOYMENT.md` → `DEPLOY.md`.
