# Contrôle public de livraison — 4CCOUNTING

Date de vérification : 2026-12-14 02:36:02 HNE (America/Toronto).

Le contrôle `scripts/verify-live.mjs` complète DEPLOY.md. Exécuter depuis un accès Internet autorisé, après accord de livraison, avec Node 22 :

```sh
node --test scripts/verify-live.node-test.mjs
node scripts/verify-live.mjs <SHA-source-complet-confirme>
```

Le SHA attendu doit être le SHA de main effectivement construit, confirmé dans Coolify et GitHub ; jamais un SHA supposé ou celui d'une PR non fusionnée. Vérifier de nouveau main après les requêtes. Le script cible uniquement https://4ccounting.on2go.ca ; 12 requêtes GET sans session ni redirection, délais limités, pas de corps de réponse ni de données privées affichés. Il vérifie l'identité de l'application, le SHA exact, PostgreSQL, les paramètres Clover requis, la configuration Suite, les pages publiques et l'accès sans session. Code de sortie 0 = contrôle HTTP public réussi, 1 = échec, 2 = SHA invalide. Le contrôle en CI utilise exclusivement des réponses simulées.

Ce contrôle ne remplace pas la vérification DNS/TLS indépendante, la preuve du déploiement et de l'image, la restauration isolée, l'approbation Clover, les reçus de webhooks/cron/Suite et la recette comptable autorisée. Ne pas utiliser un succès HTTP comme certification complète.

## Contrôle manuel GitHub Actions (2026-12-21)

Dans Actions → **Live proof — current main**, exécuter sur main uniquement. Le workflow détermine automatiquement le SHA complet de main et refuse si main a changé avant ou pendant les 12 contrôles publics. Aucune valeur de SHA historique à maintenir, aucune écriture marchande, aucun secret et aucune commande. La sortie du vérificateur et les SHA avant/après sont dans les journaux du run. Un échec DNS, HTTP, santé ou identité reste un NO-GO, même si la CI applicative est verte.

Ce workflow ne déploie pas et ne remplace ni le déploiement Coolify, ni les contrôles de restauration, Clover et Suite.

## Résultat de cette reprise

- Main `ce8689e67e717af883539d998ef2253170d2a3a4` : CI [49016533478](https://github.com/takatakca/4CCOUNTING/actions/runs/49016533478) réussie.
- PR [#9](https://github.com/takatakca/4CCOUNTING/pull/9), [#10](https://github.com/takatakca/4CCOUNTING/pull/10), [#11](https://github.com/takatakca/4CCOUNTING/pull/11), [#12](https://github.com/takatakca/4CCOUNTING/pull/12), [#13](https://github.com/takatakca/4CCOUNTING/pull/13) ouvertes, CI individuelles réussies. Aucune validation cumulative nouvelle, aucune fusion.
- Node 22.16.0 : 14/14 tests du vérificateur passés. Contrôle réel à 02:36:02 HNE : 0/12, code 1, aucun statut HTTP ni SHA observé. Résolution locale du domaine impossible ; le résolveur de contrôle externe était également inaccessible depuis cette session. Ne pas assimiler à un NXDOMAIN indépendant confirmé. Le journal précédent documente NXDOMAIN et HTTP 503.
- Le propriétaire doit identifier l'application existante et corriger/valider le DNS, puis autoriser explicitement la séquence de fusion et livraison. Aucun achat, aucun secret, aucune opération marchande ou production dans cette reprise.
