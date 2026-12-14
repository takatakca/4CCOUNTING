# 4CCOUNTING — État du projet

**Mis à jour :** 2026-12-14 09:00 HNE — succession GPT-6.2 @ Chat
**Branche / PR :** `feat/4ccounting-cash-events-read-20261214` → [PR #17](https://github.com/takatakca/4CCOUNTING/pull/17), dernier head testé `8ec9da451fd5cb65cb0537c73a19072ad6b6c25e` (documentation uniquement après le code `1d86a859825fd51676a2135fad7bd793105d0abd`, ready for review, non fusionnée). `main` = `ce8689e67e717af883539d998ef2253170d2a3a4` (inchangé). Fusion `main` réservée au propriétaire.

## En une phrase

`main` est toujours au SHA `ce8689e6`; les correctifs #9–#17 sont des PR non fusionnées. Le code de la branche #17 est testé, mais **l’application n’est pas en ligne et n’est pas certifiée LIVE**. La priorité externe reste l’identification de la ressource Coolify existante et la restauration du DNS exact.

## Vérifié

| Quoi | Résultat | Où / quand |
|---|---|---|
| `main` | `ce8689e67e717af883539d998ef2253170d2a3a4`, PR #8 fusionnée; inchangé durant cette reprise | GitHub, 2026-12-14 08:48 HNE |
| PR #9–#14 | six CI individuelles SUCCESS; correctifs de remboursements, totaux, CSV, doublons, événements Suite et vérificateur | GitHub Actions, contrôles de reprise 2026-12-14 |
| PR #16 — validation cumulative uniquement | 189/189 tests applicatifs, 14/14 tests vérificateur, 50/50 contrôles standalone/restauration synthétique; PostgreSQL 16.16, TypeScript, build SUCCESS | [CI 49279665248](https://github.com/takatakca/4CCOUNTING/actions/runs/49279665248); brouillon non fusionnable/livrable |
| PR #17 — cash events | HEAD `bc6f6e8` (doc-only après code `1d86a859`); 95/95 tests dans 9 fichiers, TypeScript, PostgreSQL 16.16, build SUCCESS | [CI 49303726879](https://github.com/takatakca/4CCOUNTING/actions/runs/49303726879), 2026-12-14 09:01 HNE |
| Contrôles de données PR #17 | timestamp borné à la plage Montréal; identifiants dupliqués refusés; aucun rapport partiel en cas d’anomalie | tests `cash-events.test.ts`, inclus dans 95/95 |
| Production — dernière sonde publique indépendante | Google et Cloudflare HTTP 200, status 3 NXDOMAIN pour A/AAAA/CNAME; 0/12 HTTPS, aucun statut HTTP applicatif, titre ou SHA | [run 49279665255](https://github.com/takatakca/4CCOUNTING/actions/runs/49279665255), observation 2026-12-14 08:59:43 HNE, tentative 2 |
| Production — nouveau contrôle local | `getent` et `curl` ne résolvent pas le domaine; `dns.google` et `cloudflare-dns.com` non plus. Ce contrôle ne permet pas de conclure à NXDOMAIN | environnement de cette reprise, 08:48 HNE |
| Coolify | onglet navigateur connecté inaccessible dans ce contexte; ressource, cible DNS, SHA déployé et PostgreSQL production non vérifiés | 2026-12-14 |

## Candidat de code — PR #17

- Écran Premium « Événements de caisse » via `GET /v3/merchants/{mId}/cash_events`, en lecture seule. Aucun POST/PUT/DELETE Clover.
- Montants signés conservés en cents; horodatages affichés en heure de Montréal. Les événements ne sont pas ajoutés aux ventes, taxes, rapprochements ou écritures.
- Pagination Clover `limit`/`offset` jusqu’à 1 000 par page, plafond 10 000 avec sonde de troncature. Validation fail-closed des montants et horodatages, plage temporelle locale vérifiée et doublons d’identifiants refusés.
- Seuls les champs minimaux (nom employé/appareil, note bornée) sont renvoyés; aucune donnée élargie brute ni adresse courriel n’est exposée.
- La documentation Clover confirme l’endpoint, les filtres `timestamp`, les expansions `employee,device` et le format User-Agent. [Endpoint](https://docs.clover.com/dev/reference/cashgetallcashevents) · [pagination](https://docs.clover.com/dev/docs/paginating-elements).
- PR #17 est prête pour revue, non fusionnée et non déployée. La permission réellement accordée par marchand et la recette Clover restent à confirmer après le rétablissement DNS/Coolify.

## Fonctions

- **Base** : livre du jour (ventes nettes, TPS/TVQ, autres taxes, pourboires, remboursements, modes), rapports ≤ 31 j,
  export CSV, ventes des plateformes (Food Hub).
- **Premium** : rapprochement des versements (import CSV vérifié dans Clover, tout-ou-rien, atomique en PostgreSQL),
  cartes-cadeaux REW4RDS (passif, écart avec la caisse). Événements de caisse : candidat read-only PR #17, non fusionné/non LIVE. **Pas encore** : coûts ST4FF, multi-succursales.
- **VIP** : historique 400 j, écritures de journal équilibrées (CSV), anomalies.
- **Loi 25** : écran « Vos données », responsable Pierre Lévesque, export JSON, demande d'effacement du propriétaire
  vérifié examinée par le responsable (conservation comptable), textes légaux FR/EN, aucun traceur.

Suite : `docs/TASK_QUEUE.md` · reprise : `docs/AGENT_HANDOFF.md` · mise en ligne : `docs/DEPLOYMENT.md` → `DEPLOY.md`.
