# 4CCOUNTING — Déploiement

Le document de référence est **`DEPLOY.md`** à la racine (étapes du propriétaire : Clover, Coolify, Food Hub).

État au 2026-12-11 : `4ccounting.on2go.ca` → **NXDOMAIN**. Première étape manquante : l'enregistrement DNS, puis
l'application Coolify + PostgreSQL 16 (`DEPLOY.md` § 5.1), puis § 7 (finalisation de décembre).
Contrôle après déploiement : `/api/health` → `ok: true`, `storageMode: "postgres"`, `missing: []`, `commit` = SHA fusionné.
