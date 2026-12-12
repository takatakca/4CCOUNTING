# 4CCOUNTING — Reprise pour le prochain agent

**Mis à jour :** 2026-12-11 — signé Taktak (Claude)

1. Lire `AGENTS.md`, le haut de `WORKLOG.md`, la PR #8 (et ses commentaires), puis `docs/PROJECT_STATUS.md` et
   `docs/TASK_QUEUE.md`. Note Drive : dossier « 4ccounting » → « 4CCOUNTING — Suivi de finalisation… ».
2. Travailler **par-dessus** la branche de la PR #8 (plusieurs agents l'ont fait : Taktak/Claude, Codex). Pas de
   réinitialisation, pas de force-push, ne jamais écraser le travail d'un autre.
3. Code de l'app : `lib/domain/` (books, settlements, settlement-storage, giftcards, journal, anomalies, index),
   `components/Panel.tsx`, `app/api/{reports,reconciliation,privacy}`. Le reste est le kit commun des 9 apps.
4. Vérifier avant chaque push : `npm run typecheck` · `npm test` (avec `SETTLEMENT_TEST_DATABASE_URL` pour PostgreSQL)
   · `npm run build`.
5. PostgreSQL local (sans Docker, session root) :
   `useradd -m pgrun && mkdir /tmp/pg && chown pgrun /tmp/pg`
   `runuser -u pgrun -- /usr/lib/postgresql/16/bin/initdb -D /tmp/pg -U postgres --auth=trust`
   `runuser -u pgrun -- /usr/lib/postgresql/16/bin/pg_ctl -D /tmp/pg -o "-p 55432 -k /tmp" -l /tmp/pg/log start`
   puis `SETTLEMENT_TEST_DATABASE_URL=postgresql://postgres@127.0.0.1:55432/postgres npm test`.
   Serveur de production : `npm run build`, copier `.next/static` et `docs/` dans `.next/standalone/`, lancer
   `node server.js` avec `DATABASE_URL`, `SESSION_SECRET`, `TOKEN_ENCRYPTION_KEY`, `APP_BASE_URL` (valeurs locales jetables).
6. Interdits : MongoDB, WordPress, Resend (courriel = SMTP seulement), achats, envois externes sans oui de Matt,
   écriture sur le marchand `RNVTBYMCKXEJ1`, secrets dans ce dépôt public.
