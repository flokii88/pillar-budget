<div align="center">
  <h1><b>Pillar Budget 💳🌊</b></h1>
  <p>
    <strong>Application PWA auto-hébergeable de budget familial et personnel — 1 seul conteneur, SQLite embarqué, zéro base externe.</strong>
  </p>
  <p>
    <a href="./README.md">🇬🇧 English</a> &nbsp;|&nbsp; <a href="./README.fr.md">🇫🇷 Lire en Français</a>
  </p>
  <p>
    <img src="https://img.shields.io/badge/Docker-1%20Conteneur-2496ED?style=flat-square&logo=docker&logoColor=white" alt="Docker 1 Conteneur" />
    <img src="https://img.shields.io/badge/Base%20de%20donn%C3%A9es-SQLite%20embarqu%C3%A9-003B57?style=flat-square&logo=sqlite&logoColor=white" alt="SQLite embarqué" />
    <img src="https://img.shields.io/badge/Backend-Node.js%2022%20%2F%20Fastify-000000?style=flat-square&logo=fastify&logoColor=white" alt="Fastify" />
    <img src="https://img.shields.io/badge/Frontend-React%2018%20%2F%20Vite%20PWA-61DAFB?style=flat-square&logo=react&logoColor=black" alt="React PWA" />
    <img src="https://img.shields.io/badge/Licence-MIT-10b981?style=flat-square" alt="Licence MIT" />
  </p>
  <br />
  <p>
    <img src="./docs/dashboard-preview.jpg" alt="Aperçu du tableau de bord Pillar Budget" width="100%" />
  </p>
</div>

**Pillar Budget** est une application web (PWA) auto-hébergeable de gestion de budget familial et personnel, inspirée de la méthode **50 / 30 / 20** (avec une répartition personnalisable **55 / 25 / 20** par défaut : Essentiel, Loisirs, Épargne). Elle fonctionne dans **un seul conteneur Docker tout-en-un** avec une **base de données SQLite embarquée**, des sauvegardes automatiques quotidiennes, un accès foyer multi-utilisateurs, l'import CSV et une synchronisation Open Banking optionnelle en lecture seule.

---

> [!NOTE]
> **🤖 Disclaimer — Développement assisté par IA**  
> Cette application a été développée avec l'aide d'agents d'intelligence artificielle (AI Coding Agents). L'architecture produit, l'expérience utilisateur (UX/UI) et les règles métier ont été conçues et pilotées humainement, tandis que l'implémentation du code (React, TypeScript, Tailwind CSS, Fastify, SQLite) a été réalisée en binôme avec l'IA.

---

## 💡 Pourquoi j'ai créé ce projet

Mon parcours dans le secteur de la **Finance en France** m'a permis de constater un paradoxe très répandu : presque tout le monde sait qu'il *faudrait* épargner, mais très peu de personnes savent concrètement *comment s'y prendre* — combien mettre de côté, où part réellement leur budget chaque mois, ou comment instaurer une routine simple et tenable sans se priver.

C'est ce constat qui m'a amené à m'intéresser à la méthode **50 / 30 / 20** (adaptable librement dans l'application, par exemple en **55 / 25 / 20**) : un cadre clair et accessible qui permet à chacun, quel que soit son niveau d'aisance avec les finances, de reprendre la main sur son budget et de transformer l'épargne en réflexe mensuel.

J'ai testé beaucoup d'applications de budget au fil des années sans jamais trouver tous les bons outils réunis au même endroit. **Excel** a longtemps fait le job grâce à sa flexibilité, mais il montrait ses limites au quotidien (saisie fastidieuse, imports CSV répétitifs, ergonomie mobile). En tant que **Product Designer** de métier, l'avènement des **agents de code** m'a enfin permis de donner vie à l'outil exact que j'avais en tête : clair, rapide, auto-hébergé et pensé pour un usage réel au quotidien.

---

## ✨ Nouveauté — Architecture unifiée 1 conteneur + SQLite embarqué

Auparavant, déployer Pillar Budget demandait **3 services distincts** (PocketBase + front Nginx + sidecar Open Banking), la création manuelle d'un compte superuser et l'import du schéma de base.

Tout est désormais réuni dans **1 seul conteneur** (`1 image · 1 port · 1 volume`) :

| | Avant (Stack PocketBase) | Maintenant (SQLite unifié) |
|---|---|---|
| **Conteneurs** | 3 (`pocketbase` + `pillar-budget` + `banking-sidecar`) | **1 seul (`pillar-budget`)** |
| **Configuration BDD** | Admin UI `:8090/_/`, superuser, `pb_schema.json` | **Zéro configuration** (migrations SQLite automatiques) |
| **Ports exposés** | `3000` + `8090` | **`3000` uniquement** |
| **Auth & Sessions** | JWT dans `localStorage` | **Cookie `HttpOnly` + sessions SQLite + `scrypt`** |
| **Sauvegardes** | Sauvegardes PocketBase manuelles | **Snapshots quotidiens propres (rétention 7 jours) + téléchargement `.db` en 1 clic** |
| **Open Banking** | Sidecar séparé + identifiants superuser | **Module intégré conditionnel** (`BANKING_ENABLED=false` par défaut) |

---

## ✨ Fonctionnalités principales

### 🧭 1. Assistant de configuration pas à pas (7 étapes)
- Choix de la **langue**, de la **devise** (`€`, `$`, `£`, `CHF`, `¥`, etc.) et des **revenus cibles** du foyer (mode simple ou détaillé).
- Répartition **Essentiel / Loisirs / Épargne** personnalisable (inspirée du **50 / 30 / 20**, réglée sur **55 / 25 / 20** par défaut).
- Configuration des **enveloppes d'épargne**, **Catégories & Types** et **Dépenses fixes récurrentes**.

### 📊 2. Tableau de bord analytique & jauges par pilier
- **Cartes KPI mensuelles** : Revenus réels, Dépenses totales, Solde du mois et Épargne réelle.
- **Jauges de budget** : barres de progression visuelles avec alerte immédiate en cas de dépassement.
- **Suivi intelligent des dépenses fixes** : vue mensuelle des charges passées vs en attente, avec rapprochement automatique (mot-clé + tolérance de montant) ou pointage en 1 clic.
- **Ventilation de l'épargne & graphique d'évolution sur 6 mois**.

### ⚡ 3. Transactions mensuelles & rapprochement bancaire
- **Édition rapide en ligne** directement dans le tableau (date, libellé, montant, type, catégorie).
- **Exclusion en 1 clic** des virements internes ou remboursements exceptionnels.
- **Rapprochement bancaire** pour comparer votre solde calculé avec votre solde bancaire réel.

### 🏊‍♂️ 4. Import CSV & catégorisation automatique (Swimlanes)
- **Mapping CSV universel** compatible avec n'importe quel export bancaire et détection des doublons avant import.
- **Moteur de règles par mots-clés** (`NETFLIX`, `CARREFOUR`, `EDF`, …) avec application rétroactive en 1 clic.
- **Vue Swimlanes Kanban** pour trier visuellement les opérations restantes.

### 🔐 5. Foyer multi-utilisateurs & Sécurité renforcée
- **Gestion du foyer sans SMTP** : invitation de membres avec changement de mot de passe forcé à la première connexion et récupération hors-ligne via clé `BF-...` hashée.
- **Sécurité par conception** : cookies `HttpOnly; SameSite=Lax` (`Secure` auto-détecté en HTTPS), hashage `scrypt`, protection CSRF `Origin`/`Sec-Fetch-Site`, `Cache-Control: no-store` sur `/api/*`, redaction Pino des secrets, en-têtes CSP, conteneur non-root en lecture seule.
- **Interface bilingue (FR / EN)**, thème Clair / Sombre, PWA installable sur mobile et desktop.

### 🏦 6. Synchronisation Open Banking (Optionnelle)
- **Synchronisation automatique en lecture seule** via **Enable Banking** (agrégateur agréé AISP), synchro automatique 2×/jour (`BANKING_SYNC_INTERVAL_HOURS=12`), synchro manuelle à la demande et indicateur d'état + date/heure de dernière synchro dans la barre supérieure.
- **Déduplication CSV ↔ Banque** pour éviter les doublons lors de la transition depuis l'import CSV.
- **Fail-fast & chiffré** : désactivé par défaut (`BANKING_ENABLED=false`) ; refuse de démarrer si activé sans HTTPS (`PUBLIC_BASE_URL`), clé 256 bits (`BANKING_ENCRYPTION_KEY`, AES-256-GCM) et configuration Enable Banking valide.

---

## 🚀 Démarrage rapide (Docker Compose)

### Pré-requis
- **Docker Engine** (v20.10+) et **Docker Compose** (v2+) sur votre machine, NAS (Synology, Unraid, TrueNAS), Raspberry Pi ou serveur.
- Un seul port disponible sur votre hôte (par défaut : `3000`).

### 1. Créez votre `docker-compose.yml`

```yaml
services:
  pillar-budget:
    image: ghcr.io/flokii88/pillar-budget:latest
    container_name: pillar-budget
    restart: unless-stopped
    ports:
      - "${PILLAR_BUDGET_PORT:-3000}:3000"
    volumes:
      - pillar_data:/data
    security_opt:
      - no-new-privileges:true
    read_only: true
    tmpfs:
      - /tmp

volumes:
  pillar_data:
```

### 2. Lancez le conteneur

```bash
docker compose pull
docker compose up -d
```

### 3. Accédez à l'application
- Ouvrez **`http://localhost:3000`** (ou `http://<IP-DE-VOTRE-SERVEUR>:3000`).
- **Nouvel utilisateur** : créez le premier compte du foyer, sauvegardez votre **Clé de secours personnelle (`BF-...`)**, puis suivez l'**assistant de configuration en 7 étapes**.
- **Déjà utilisateur PocketBase** : cliquez directement sur **« Importer `pb_data/data.db` »** sur l'écran d'accueil (voir ci-dessous).

---

## 🔄 Migrer depuis PocketBase

Si vous utilisiez déjà Pillar Budget avec PocketBase, un moteur de migration atomique intégré importe **l'intégralité de vos données** (`users`, `transactions`, `fixed_expenses`, `budget_rules`, `categories`, `budget_types`, `categorization_rules`, `bank_connections` et `bank_accounts`) en préservant tous les identifiants, vos clés de secours et vos mots de passe actuels (conversion transparente `bcrypt → scrypt` dès la première connexion).

### Option A — Import en 1 clic depuis l'interface (Recommandée)
1. Dans votre ancienne Admin UI PocketBase (`:8090/_/`), allez dans **Settings → Backups → Create new backup**, téléchargez le `.zip` et extrayez **`data.db`**.
2. Démarrez le nouveau conteneur Pillar Budget avec un volume `/data` vide et ouvrez `http://<IP-DE-VOTRE-SERVEUR>:3000`.
3. Cliquez sur **« Déjà utilisateur PocketBase ? Importer `pb_data/data.db` »** et sélectionnez votre fichier `data.db`.
4. Connectez-vous avec votre email et votre mot de passe habituels.

*(Par sécurité, l'endpoint HTTP de migration est strictement verrouillé et renvoie `409 Conflict` dès qu'au moins un utilisateur existe en base.)*

### Option B — Migration en ligne de commande (CLI)
```bash
docker compose run --rm -v /chemin/vers/pb_data:/import:ro pillar-budget \
  node dist/cli.js migrate-from-pocketbase /import/data.db
```

---

## 💾 Sauvegardes, Restauration & CLI d'administration

Vos données sont stockées dans `/data/pillar.db` (SQLite mode WAL), garantissant une continuité totale entre votre ordinateur et votre mobile (PWA).

- **Snapshots quotidiens automatiques** : un snapshot SQLite propre et intègre (compatible WAL) est créé chaque jour dans `/data/backups/pillar-YYYY-MM-DD.db` avec une **rétention glissante de 7 jours** (configurable via `BACKUP_RETENTION_DAYS`). Vous pouvez sauvegarder `/data/backups/` à chaud via Synology HyperBackup, restic, Borg ou rsync sans arrêter le conteneur.
- **Téléchargement manuel en 1 clic** : dans **Paramètres → Données → Télécharger (.db)**.
- **Restaurer une sauvegarde (à froid)** :
  ```bash
  docker compose stop pillar-budget
  docker compose run --rm -v /chemin/vers/backup:/backup:ro pillar-budget \
    node dist/cli.js restore /backup/pillar-2026-12-28.db
  docker compose start pillar-budget
  ```
- **Réinitialisation de mot de passe en dernier recours** (si perte simultanée du mot de passe et de la clé `BF-...`) :
  ```bash
  docker compose exec pillar-budget node dist/cli.js reset-password votre@email.com
  ```

---

## 🏦 Synchronisation bancaire & mentions légales (Optionnelle)

Pour activer Open Banking, ajoutez un fichier `.env.banking` (basé sur [`server/.env.example`](server/.env.example)) et montez votre clé privée RSA Enable Banking en lecture seule dans le même conteneur unique. Guide complet : [`docs/banking/ENABLE_BANKING.md`](docs/banking/ENABLE_BANKING.md).

- Pillar Budget **n'est ni un établissement financier ni un prestataire de services de paiement**, et n'est **pas affilié** à Enable Banking ni à votre banque.
- L'accès aux comptes est opéré par Enable Banking, agrégateur agréé AISP. Pillar Budget ne voit **jamais** vos identifiants bancaires et fonctionne strictement en **lecture seule**.
- L'application est **auto-hébergée** : vos données restent sur votre propre serveur. Le projet n'héberge aucun service, n'a accès à aucune donnée et n'inclut aucune télémétrie.
- Vous créez et conservez **vos propres clés** chez l'agrégateur. Ne les partagez ni ne les commitez jamais.
- Vous êtes responsable de la sécurisation de votre instance (HTTPS obligatoire pour Open Banking, mises à jour, sauvegardes, contrôle d'accès).
- Le logiciel est fourni « en l'état », sans garantie, sous licence MIT. Vous utilisez les services d'Enable Banking selon **leurs** conditions d'utilisation.

Changelog : [`CHANGELOG.md`](CHANGELOG.md) · Politique de sécurité : [`SECURITY.md`](SECURITY.md) · Décisions d'architecture : [`docs/banking/DECISIONS.md`](docs/banking/DECISIONS.md).

---

## ☕ Soutenir le projet

Si **Pillar Budget** vous aide à reprendre le contrôle de vos finances et à remplacer vos anciens tableaux Excel, vous pouvez soutenir mon travail en m'offrant un café :

[![Buy Me A Coffee](https://img.shields.io/badge/Buy%20Me%20A%20Coffee-flokii88-FFDD00?style=for-the-badge&logo=buy-me-a-coffee&logoColor=black)](https://buymeacoffee.com/flokii88)

👉 **[buymeacoffee.com/flokii88](https://buymeacoffee.com/flokii88)**
