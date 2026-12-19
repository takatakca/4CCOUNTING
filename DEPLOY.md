# DEPLOY — 4CCOUNTING by TAKATAK (`VQTZE8C31D8MW`)

État de reprise du 14 décembre 2026 à 09:06 HNE. `main` reste au SHA `ce8689e6`; PR #9–#17 non fusionnées. La note du 30 octobre confirmait cinq permissions de lecture et trois paliers CAD. Le reçu individuel de Clover du 10 novembre 2026 à 01 h 07 (Montréal) confirme la soumission de 4CCOUNTING. Vérifier la décision courante au portail avant toute action. Voici exactement ce qui reste, pour la vague portail (aucun secret ici — noms de variables seulement).

## 1. Developer Dashboard (portail développeur Clover, compte 9KJ25ATT15TTW)

- [ ] Ouvrir l'app `VQTZE8C31D8MW` → vérifier nom, pays (Canada), type d'app.
- [ ] **Permissions** à demander : Orders R · Payments R · Merchant R · Employees R · Inventory R (justifications dans `docs/listing/` quand un package existe).
- [ ] **OAuth** : régler l'URL de redirection à `{APP_BASE_URL}/api/clover/connect/callback`.
- [ ] **Webhooks** : régler l'URL à `{APP_BASE_URL}/api/clover/webhooks`, abonner les événements : O, P, CA, A ; coller le `verificationCode` reçu au premier POST ; noter le code d'auth du webhook → variable `CLOVER_WEBHOOK_AUTH` (coffre/serveur, jamais ici).
- [ ] **Facturation App Market** : créer les 3 plans d'abonnement — **Base 50 $/mois · Premium 100 $/mois · VIP 150 $/mois** (CAD) et y associer les fonctionnalités du README.
- [ ] **Fiche marketplace** : téléverser description FR/EN + légaux depuis `docs/listing/` ; icône, couverture et captures (voir la liste de contrôle du package ; couvertures premium dans `~/workspace/clover-apps/assets-premium/` quand elles existent) ; vidéo de démo à tourner depuis le prototype.

## 2. Variables d'environnement (serveur de l'app — noms seulement)

`CLOVER_APP_ID` (= `VQTZE8C31D8MW`) · `CLOVER_CLIENT_ID` · `CLOVER_CLIENT_SECRET` · `CLOVER_WEBHOOK_AUTH` · `CLOVER_API_BASE` · `APP_BASE_URL` · `DATABASE_URL`

## 3. Test

- [ ] Installer l'app sur le marchand de test et compléter le flux OAuth (connect/start → callback).
- [ ] Déclencher un événement de chaque type abonné et vérifier la réception au webhook (200, en-tête X-Clover-Auth validé).
- [ ] Suivre les instructions de test du package (`docs/listing/PACKAGE.md`) pour la revue Clover.

## 4. Soumission

- [ ] Consulter le statut de révision individuel. Si une action est requise, Matt confirme la soumission après vérification de la fiche, des plans et des tests ci-dessus.

## 5. Mise en ligne de l’app (Coolify) — ajouté 2026-10-28

Le code est maintenant une vraie application Next.js 16 (OAuth Clover, webhooks, base de données, tableau de bord).
Adresse cible : `https://4ccounting.on2go.ca`.

> **2026-12-14 — LIVE NO-GO :** sonde publique indépendante relancée à 08:59:43 HNE (tentative 3) : Google et Cloudflare HTTP 200, status 3 NXDOMAIN pour A/AAAA/CNAME; 0/12 HTTPS et aucun statut applicatif/SHA ([run 49279665255](https://github.com/takatakca/4CCOUNTING/actions/runs/49279665255)). Le contrôle local 08:48 HNE ne résout ni ce domaine ni les résolveurs externes et ne fournit donc pas de nouveau verdict.

Avant toute modification, identifier la ressource Coolify existante correspondant exactement à `takatakca/4CCOUNTING`, confirmer sa branche, son domaine et sa cible DNS. **Ne pas créer de ressource ou de base en double et ne jamais deviner l’adresse IP.**

### 5.1 Coolify (propriétaire)

1. **Retrouver la ressource d’application existante** dans Coolify et confirmer le dépôt exact `takatakca/4CCOUNTING`,
   la branche `main`, le build pack Dockerfile, le port **3000** et le domaine `https://4ccounting.on2go.ca`.
   Ne pas choisir « New resource » si une ressource correspondante existe. Toute création nouvelle exige une confirmation
   explicite du propriétaire après vérification qu’il n’existe aucun doublon.
2. **Retrouver la base PostgreSQL existante** rattachée à cette app et confirmer volume persistant, sauvegardes et URL interne.
   Ne pas créer une seconde base ni remplacer `DATABASE_URL` avant d’avoir identifié la base et protégé les données.
   Une nouvelle base PostgreSQL 16 n’est créée qu’après confirmation qu’aucune base de production n’existe et autorisation du propriétaire.
3. Variables d'environnement (Runtime) — **noms seulement ici, valeurs dans Coolify** :

| Variable | Valeur |
|---|---|
| `CLOVER_APP_ID` | `VQTZE8C31D8MW` |
| `CLOVER_CLIENT_SECRET` | App Secret (Developer Dashboard → app `VQTZE8C31D8MW` → App Settings) |
| `CLOVER_WEBHOOK_AUTH` | code d'auth du webhook (après la vérification, étape 5.2) |
| `CLOVER_API_BASE` | `https://api.clover.com` (sandbox : `https://apisandbox.dev.clover.com`) |
| `APP_BASE_URL` | `https://4ccounting.on2go.ca` |
| `DATABASE_URL` | URL PostgreSQL de Coolify |
| `TOKEN_ENCRYPTION_KEY` | `openssl rand -hex 32` (scelle les jetons Clover des marchands — ne jamais la changer après) |
| `SESSION_SECRET` | `openssl rand -hex 32` |
| `ADMIN_TOKEN` | `openssl rand -hex 24` |
| `OWN_MERCHANTS` | `YJ4W50YPJQSQ1` (On2GO.CA) et nos autres marchands : forfait VIP, jamais facturés |
| `NEVER_WRITE_MERCHANTS` | `RNVTBYMCKXEJ1` (On2GO.ca dormant — lecture seule) |
| `FOODHUB_URL` / `FOODHUB_SUITE_SECRET` | facultatif — lien Suite TAKATAK (voir 5.3) |

4. Après autorisation de livraison et fusion des PR approuvées, déployer. Vérifier `https://4ccounting.on2go.ca/api/health` → `"ok": true`, `"storageMode": "postgres"`, `"missing": []`.
5. Tâche planifiée Coolify (toutes les 5 min) : `curl -fsS -H "Authorization: Bearer $ADMIN_TOKEN" https://4ccounting.on2go.ca/api/cron`.

### 5.2 Developer Dashboard Clover (app `VQTZE8C31D8MW`)

- **App Settings → Site URL** : `https://4ccounting.on2go.ca` · **Alternate Launch Path** : `/api/clover/connect/callback`
- **REST Configuration → Default OAuth Response** : `Code`
- **Webhooks → URL** : `https://4ccounting.on2go.ca/api/clover/webhooks` → Clover envoie un `verificationCode` : il apparaît dans les
  journaux Coolify (`[4ccounting] Clover webhook verification code: …`) et ici :
  `curl -H "Authorization: Bearer $ADMIN_TOKEN" https://4ccounting.on2go.ca/api/clover/webhooks` → le coller dans le Dashboard →
  copier le code d'auth affiché dans `CLOVER_WEBHOOK_AUTH` → redeploy.
- Événements : O, P, CA, A.
- Plans de facturation : les noms doivent contenir **Base**, **Premium** ou **VIP** (l'app lit le palier depuis le nom du plan).
- Légaux : `https://4ccounting.on2go.ca/legal/privacy`, `/legal/terms`, `/legal/confidentialite`, `/legal/conditions` (si présents dans `docs/legal/`).

### 5.3 Suite TAKATAK (facultatif, avec Food Hub)

Food Hub (Coolify) : `FOODHUB_SUITE_4CCOUNTING_URL=https://4ccounting.on2go.ca/api/suite/events` et
`FOODHUB_SUITE_4CCOUNTING_SECRET=<openssl rand -hex 32>` ; ici : `FOODHUB_URL=https://foodhub.on2go.ca` et
`FOODHUB_SUITE_SECRET=<la même valeur>`. Contrat : `takatakca/foodhubca` → `docs/TAKATAK_SUITE.md`.

### 5.4 Test sur le marchand de test

Installer l'app sur le marchand de test → l'ouvrir depuis le tableau de bord Clover → on arrive sur
`https://4ccounting.on2go.ca/app` connecté. Déclencher une commande / un paiement → vérifier dans les journaux que le webhook passe (200).

### 5.5 Ce qui reste (code)

Voir `README.md` › « État du code ».

## 6. Tableau de bord premium, rôles et suite — ajouté 2026-10-29

1. **Clover Developer Dashboard → l'app → Permissions : cocher « Employees : Read »** (si ce n'est pas déjà fait). Sans
   elle, Clover ne dit pas le rôle de la personne qui ouvre l'app : tout le monde est traité comme propriétaire (bannière
   dans Compte → Actions autorisées). Après le changement, rouvrir l'app depuis Clover.
2. Rien d'autre à régler pour le menu, le compte, les actions autorisées et le journal : tout est dans l'app.
3. Optionnel : `SUPPORT_URL` (adresse https de la page de soutien TAKATAK) ajoute le bouton « Écrire au soutien » dans
   Aide.
4. Suite TAKATAK : avec `FOODHUB_URL` + `FOODHUB_SUITE_SECRET` réglés, l'app annonce à Food Hub chaque restaurant qui
   l'installe ou la retire, et lit l'annuaire pour son sélecteur d'apps. Il faut la version de Food Hub qui a
   `/api/suite/v1/directory` (PR Food Hub #102). La tâche planifiée `/api/cron` renvoie les annonces manquées et vide le
   journal d'activité de plus de 180 jours.
5. Vérifier après déploiement : ouvrir l'app depuis Clover → le menu de gauche, Compte → Profil (votre nom et votre rôle
   « confirmé »), Compte → Actions autorisées, TAKATAK Suite (les apps installées s'affichent « Installée »).

### Demandes d’effacement du commerce

Dans Vos données, le propriétaire confirmé enregistre une demande par commerce. Une nouvelle soumission affiche la même date. Le responsable peut consulter la file dans la base privée de 4CCOUNTING avec la requête en lecture seule ci-dessous. Traiter également les demandes individuelles reçues à l’adresse de confidentialité. Avant tout effacement, vérifier l’identité, les pièces à conserver et les obligations applicables avec le comptable, puis consigner la décision, les données visées et la réponse dans le dossier privé. Le formulaire ne déclenche aucun envoi de courriel.

```sql
SELECT key, value->>'requestedAt' AS requested_at
FROM app_kv
WHERE key LIKE 'm:%:privacy:erasure-request'
  AND value->>'status' = 'pending_review'
ORDER BY value->>'requestedAt';
```
