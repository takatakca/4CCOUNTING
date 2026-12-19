# 4CCOUNTING — Déploiement

**Mis à jour :** 2026-12-14 09:06 HNE.

`main` = `ce8689e67e717af883539d998ef2253170d2a3a4`. PR #9–#17 non fusionnées; PR #16 est une validation cumulative de brouillon uniquement.

**LIVE : NO-GO.** Dernière sonde publique indépendante relancée à 08:59:43 HNE (tentative 3) : Google et Cloudflare confirment NXDOMAIN pour A/AAAA/CNAME; 0/12 HTTPS et aucun SHA servi ([run 49279665255](https://github.com/takatakca/4CCOUNTING/actions/runs/49279665255)). Le contrôle local 08:48 HNE ne peut résoudre ni le domaine ni les résolveurs externes; il n’ajoute aucune preuve DNS indépendante.

**Prochaine action :** identifier la ressource Coolify existante correspondant exactement à `takatakca/4CCOUNTING`, confirmer sa cible, puis rétablir `4ccounting.on2go.ca`. Ne pas créer de ressource/base en double et ne pas deviner l’IP. Après DNS : TLS, `/api/health` (`ok`, PostgreSQL, `missing: []`, SHA exact), routes publiques/protégées, base persistante/restauration, Clover et recette autorisée.

Voir `DEPLOY.md` pour les étapes du propriétaire. Aucun secret ni valeur de variable ne doit être ajouté aux notes.
