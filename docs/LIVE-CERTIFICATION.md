# Contrôle public de livraison — 4CCOUNTING

Date de vérification : 2026-12-14 02:36:02 HNE (America/Toronto).

Le contrôle `scripts/verify-live.mjs` complète DEPLOY.md. Exécuter depuis un accès Internet autorisé, après accord de livraison, avec Node 22 :

```sh
node --test scripts/verify-live.node-test.mjs
node scripts/verify-live.mjs <SHA-source-complet-confirme>
```

Le SHA attendu doit être le SHA de main effectivement construit, confirmé dans Coolify et GitHub ; jamais un SHA supposé ou celui d'une PR non fusionnée. Vérifier de nouveau main après les requêtes. Le script cible uniquement https://4ccounting.on2go.ca ; 12 requêtes GET sans session ni redirection, délais limités, pas de corps de réponse ni de données privées affichés. Il vérifie l'identité de l'application, le SHA exact, PostgreSQL, les paramètres Clover requis, la configuration Suite, les pages publiques et l'accès sans session. Code de sortie 0 = contrôle HTTP public réussi, 1 = échec, 2 = SHA invalide. Le contrôle en CI utilise exclusivement des réponses simulées.

Ce contrôle ne remplace pas la vérification DNS/TLS indépendante, la preuve du déploiement et de l'image, la restauration isolée, l'approbation Clover, les reçus de webhooks/cron/Suite et la recette comptable autorisée. Ne pas utiliser un succès HTTP comme certification complète.

## Résultat de cette reprise

- Main `ce8689e67e717af883539d998ef2253170d2a3a4` : CI [49016533478](https://github.com/takatakca/4CCOUNTING/actions/runs/49016533478) réussie.
- PR [#9](https://github.com/takatakca/4CCOUNTING/pull/9), [#10](https://github.com/takatakca/4CCOUNTING/pull/10), [#11](https://github.com/takatakca/4CCOUNTING/pull/11), [#12](https://github.com/takatakca/4CCOUNTING/pull/12), [#13](https://github.com/takatakca/4CCOUNTING/pull/13) ouvertes, CI individuelles réussies. Aucune validation cumulative nouvelle, aucune fusion.
- Node 22.16.0 : 14/14 tests du vérificateur passés. Contrôle réel à 02:36:02 HNE : 0/12, code 1, aucun statut HTTP ni SHA observé. Résolution locale du domaine impossible ; le résolveur de contrôle externe était également inaccessible depuis cette session. Ne pas assimiler à un NXDOMAIN indépendant confirmé. Le journal précédent documente NXDOMAIN et HTTP 503.
- Le propriétaire doit identifier l'application existante et corriger/valider le DNS, puis autoriser explicitement la séquence de fusion et livraison. Aucun achat, aucun secret, aucune opération marchande ou production dans cette reprise.


## Reprise du 14 décembre 2026, 05:43 HNE

Le candidat cumulatif #16 intègre désormais un correctif indépendant d'intégrité des rapports Clover. Les montants explicites non numériques, fractionnaires ou hors entier sûr, les taux mal formés et les agrégats quotidiens ou de période non représentables sont refusés. Les champs optionnels absents ou nuls conservent leur traitement existant. Les noms des modes de paiement sont des clés littérales ; les CSV conservent exactement les cents, y compris les montants négatifs et les libellés contenant un retour chariot. La vérification de l'équilibre du journal utilise des sommes entières exactes. Les conventions existantes de ventilation fiscale et de remboursements restent inchangées ; aucun nouvel arbitrage comptable, aucune modification du kit commun.

- Reproduction : [CI 49267380185](https://github.com/takatakca/4CCOUNTING/actions/runs/49267380185), SHA `fe7c4e391f8a0dadf4afd0e55b097e68886dc006`, 20 échecs ciblés sur 21 nouveaux tests, 169 autres tests réussis au total.
- Correction : [CI 49267753626](https://github.com/takatakca/4CCOUNTING/actions/runs/49267753626), SHA `2ff548e78b82833b24d7ba68313080c9f9362ad3`, job 151577809238 : 189/189 tests applicatifs (14 fichiers), 14/14 vérificateur public simulé, 0 ignoré pour le vérificateur, TypeScript, PostgreSQL 16.16, build Next.js.
- [Sonde 49267753603](https://github.com/takatakca/4CCOUNTING/actions/runs/49267753603) sur ce SHA, job 151577808887, observation 2026-12-14T10:42:30.056534Z : Google et Cloudflare répondent HTTP 200 sur leurs API DNS et Status=3 NXDOMAIN pour A, AAAA, CNAME. 0/12 contrôles HTTPS, URLError, aucun statut HTTP applicatif, titre ou SHA servi. Ce résultat confirme un blocage DNS, non un HTTP 503. Cette sonde utilise uniquement des lectures publiques, sans identifiants marchands.
- **Blocage :** l'opérateur autorisé doit identifier la ressource Coolify existante correspondant exactement à ce dépôt et rétablir le DNS `4ccounting.on2go.ca`. Ne pas deviner une cible DNS ni créer un doublon. Main non modifié ; aucune fusion/livraison. PostgreSQL production, restauration, Clover, Suite et recette marchande demeurent non prouvés.

Verdict : CI technique réussie sur le candidat, production NO-GO.
