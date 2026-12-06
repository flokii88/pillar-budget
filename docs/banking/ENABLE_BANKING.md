# Guide de mise en place — Synchronisation bancaire avec Enable Banking

Ce guide explique étape par étape comment activer et configurer la synchronisation bancaire automatique dans **Pillar Budget** avec **Enable Banking**.

> [!IMPORTANT]
> La synchronisation bancaire est **entièrement optionnelle** et **désactivée par défaut** (`BANKING_ENABLED=false`).  
> L'import CSV reste toujours disponible et fonctionnel.  
> Pillar Budget ne voit **jamais** vos identifiants bancaires : la connexion s'effectue en **lecture seule** (AISP) via une redirection sécurisée chez votre banque.

---

## 1. Architecture & fonctionnement

Pillar Budget utilise une approche **100 % auto-hébergée (Option A)** : chaque foyer crée sa propre application gratuite chez Enable Banking et garde le contrôle exclusif de ses clés.

```
Navigateur (Pillar Budget)
   │  HTTPS (https://budget.votre-domaine.tld)
   ▼
Reverse Proxy HTTPS (Nginx Proxy Manager, Traefik, Caddy, Cloudflare Tunnel…)
   │
   ▼
Conteneur pillar-budget (Nginx :80)
   ├── /                → Application React (PWA)
   ├── /legal/privacy   → Politique de confidentialité (pour Enable Banking)
   ├── /legal/terms     → Conditions d'utilisation (pour Enable Banking)
   └── /api/banking/*   → Reverse proxy interne vers http://banking-sidecar:3001
                              │
                              ├── PocketBase (stockage chiffré AES-256-GCM des sessions + transactions)
                              └── https://api.enablebanking.com (JWT signé avec votre clé RSA)
```

- **Chiffrement au repos** : les sessions bancaires sont chiffrées en **AES-256-GCM** avec votre `BANKING_ENCRYPTION_KEY` (conservée hors de `pb_data`).
- **Auto-migration PocketBase** : au démarrage (quand `BANKING_ENABLED=true`), `banking-sidecar` crée automatiquement les collections `bank_connections` (accès superuser uniquement) et `bank_accounts`, et ajoute les champs bancaires à `transactions`.
- **Opérations comptabilisées uniquement** : seules les opérations `booked` (passées en compte) sont synchronisées. Les opérations en attente (`pending`) sont ignorées.

---

## 2. Prérequis

1. **HTTPS obligatoire** : votre instance Pillar Budget doit être accessible via un nom de domaine en **HTTPS** (ex. `https://budget.exemple.fr`) derrière un reverse proxy (Caddy, Traefik, Nginx Proxy Manager, Cloudflare Tunnel…).  
   *Le sidecar refuse volontairement de démarrer si `PUBLIC_BASE_URL` n'est pas en `https://`.*
2. **PocketBase ≥ 0.23** accessible depuis le conteneur `banking-sidecar`, avec un compte superuser (`_superusers`).
3. **Un compte développeur gratuit Enable Banking** : [https://enablebanking.com/cp/](https://enablebanking.com/cp/).
4. **Isolation par foyer** : chaque foyer doit utiliser sa propre instance (base `pb_data`, sidecar et clé de chiffrement dédiés).

---

## 3. Étape 1 — Créer l'application sur Enable Banking

### Choisir entre `SANDBOX` et `PRODUCTION`
- **`SANDBOX`** : idéal pour tester le flux complet avec des banques fictives sans toucher à vos vrais comptes.
- **`PRODUCTION`** : requis pour connecter vos vrais comptes bancaires.

> [!NOTE]
> Chez Enable Banking, **une application `SANDBOX` ne peut pas être convertie en `PRODUCTION`**. Si vous commencez en `SANDBOX`, il faudra créer une seconde application dédiée pour passer en `PRODUCTION`.

### Procédure dans le Control Panel Enable Banking
1. Connectez-vous sur [https://enablebanking.com/cp/](https://enablebanking.com/cp/).
2. Créez une nouvelle application (`SANDBOX` ou `PRODUCTION`).
3. **Générez la paire de clés RSA 4096 bits** (directement depuis le Control Panel ou localement via OpenSSL) :
   ```bash
   openssl genrsa -out enable_banking_private.pem 4096
   openssl req -new -x509 -key enable_banking_private.pem -out enable_banking_cert.pem -days 3650 -subj "/CN=pillar-budget"
   ```
   - Importez le certificat public (`enable_banking_cert.pem`) dans Enable Banking (ou téléchargez la clé privée générée par Enable Banking).
   - Stockez la clé privée `.pem` sur votre serveur **en dehors du dépôt Git et en dehors de `pb_data`**, par exemple :
     ```bash
     sudo mkdir -p /etc/pillar-budget/secrets
     sudo mv enable_banking_private.pem /etc/pillar-budget/secrets/enable_banking.pem
     sudo chmod 600 /etc/pillar-budget/secrets/enable_banking.pem
     ```
4. **Renseignez l'URL de redirection (`redirect_urls`)** — doit correspondre **au caractère près** à votre domaine :
   ```
   https://<votre-domaine>/api/banking/callback
   ```
5. **En mode `PRODUCTION` uniquement**, renseignez les champs complémentaires :
   - **Description** : ex. *Usage personnel / suivi du budget familial auto-hébergé*.
   - **GDPR Email** : votre adresse de contact.
   - **Privacy Policy URL** : `https://<votre-domaine>/legal/privacy` *(page déjà intégrée dans Pillar Budget)*.
   - **Terms of Service URL** : `https://<votre-domaine>/legal/terms` *(page déjà intégrée dans Pillar Budget)*.
   *(Des modèles modifiables sont aussi disponibles dans `docs/banking/templates/`.)*
6. **En mode `PRODUCTION` (accès gratuit / restreint)** : **ajoutez vos propres comptes/banques à la liste autorisée (whitelist)** dans le Control Panel Enable Banking. Aucun contrat B2B n'est nécessaire pour un usage personnel restreint à vos propres comptes.
7. Notez votre **Application ID** (`kid`, au format UUID) affiché dans Enable Banking.

---

## 4. Étape 2 — Configurer `.env.banking`

1. Générez une clé de chiffrement aléatoire de 256 bits (64 caractères hexadécimaux) :
   ```bash
   openssl rand -hex 32
   ```
2. Copiez le fichier modèle à la racine de votre dossier Docker Compose :
   ```bash
   cp banking-sidecar/.env.example .env.banking
   chmod 600 .env.banking
   ```
   *(Le fichier `.env.banking` est ignoré par Git — ne le commitez jamais.)*

3. Complétez `.env.banking` :

| Variable | Obligatoire | Exemple | Description |
| --- | :---: | --- | --- |
| `BANKING_ENABLED` | Oui | `true` | Active la synchronisation bancaire (`false` par défaut). |
| `PUBLIC_BASE_URL` | Oui | `https://budget.exemple.fr` | URL publique **HTTPS** de Pillar Budget (sans `/` final). |
| `BANKING_ENCRYPTION_KEY` | Oui | `a1b2c3...` (64 car. hex) | Clé AES-256-GCM pour chiffrer les sessions en base. |
| `POCKETBASE_URL` | Oui | `http://pocketbase:8090` | URL interne (ou locale) de PocketBase vue par le sidecar. |
| `POCKETBASE_ADMIN_EMAIL` | Oui | `service@exemple.fr` | Email du compte superuser PocketBase. |
| `POCKETBASE_ADMIN_PASSWORD` | Oui | `...` | Mot de passe du compte superuser PocketBase. |
| `ENABLE_BANKING_ENV` | Oui | `PRODUCTION` | `SANDBOX` ou `PRODUCTION`. |
| `ENABLE_BANKING_APP_ID` | Oui | `xxxxxxxx-xxxx-...` | Application ID (`kid`) fourni par Enable Banking. |
| `ENABLE_BANKING_PRIVATE_KEY_PATH` | Oui | `/run/secrets/enable_banking_private.pem` | Chemin de la clé privée **dans le conteneur**. |
| `BANKING_SYNC_INTERVAL_HOURS` | Non | `12` | Fréquence de synchro auto en heures (`1` à `168`, défaut `12` = 2×/jour). |
| `LOG_LEVEL` | Non | `info` | Niveau de logs Pino (`info`, `warn`, `error`, `debug`). |

4. Indiquez le chemin de votre clé privée sur l'hôte dans un fichier `.env` (au même niveau que `docker-compose.yml`) :
   ```env
   ENABLE_BANKING_PRIVATE_KEY_HOST_PATH=/etc/pillar-budget/secrets/enable_banking.pem
   ```

---

## 5. Étape 3 — Démarrer la stack & vérifier avec `doctor`

1. Téléchargez les images et démarrez **Pillar Budget** + **`banking-sidecar`** :
   ```bash
   docker compose pull
   docker compose up -d
   ```
2. Lancez l'outil de diagnostic intégré pour valider la configuration (HTTPS, clé de chiffrement, clé RSA, connexion PocketBase) :
   ```bash
   docker compose exec banking-sidecar npm run doctor
   ```
   Si tout est vert, vous pouvez également vérifier les logs du sidecar :
   ```bash
   docker compose logs -f banking-sidecar
   ```
   Au premier démarrage, le sidecar applique automatiquement le schéma PocketBase (`bank_connections`, `bank_accounts`, champs bancaires de `transactions`) puis démarre le planificateur automatique.

---

## 6. Étape 4 — Connecter sa banque dans Pillar Budget

1. Ouvrez Pillar Budget en **HTTPS** (`https://<votre-domaine>`) et connectez-vous.
2. Allez dans **Paramètres → Synchronisation bancaire**.
3. Cliquez sur **Connecter une banque**, sélectionnez votre pays puis votre établissement bancaire.
4. Vous êtes redirigé vers votre banque pour l'authentification forte (**SCA**). Une fois validée, vous revenez automatiquement dans Pillar Budget.
5. Vos comptes liés apparaissent :
   - Vous pouvez lancer une **synchronisation manuelle** depuis la carte des comptes liés.
   - Une **synchronisation automatique** tourne en arrière-plan **2 fois par jour** (toutes les 12h par défaut).
   - Les opérations déjà importées par CSV sont rapprochées automatiquement pour éviter les doublons.
   - Selon votre banque (DSP2), le consentement expire après **90 à 180 jours** : une bannière d'alerte s'affiche dans l'application **14 jours avant expiration** pour le renouveler en un clic.

---

## 7. Dépannage (Troubleshooting)

| Symptôme | Cause probable & solution |
| --- | --- |
| Le sidecar s'arrête immédiatement avec `PUBLIC_BASE_URL must use HTTPS` | Votre URL commence par `http://`. Utilisez un reverse proxy HTTPS et mettez `https://...` dans `.env.banking`. |
| `EACCES` ou fichier clé privée introuvable dans le conteneur | Vérifiez `ENABLE_BANKING_PRIVATE_KEY_HOST_PATH` et les permissions du fichier `.pem` (le conteneur tourne en utilisateur non-root `node` ; si besoin `chmod 644` ou `chown` adapté sur un dossier restreint `chmod 700`). |
| Erreur `redirect_url` lors de la redirection Enable Banking | L'URL déclarée dans Enable Banking doit être exactement `https://<votre-domaine>/api/banking/callback` (même protocole, même sous-domaine, sans `/` final). |
| `/api/banking/callback` ou `/legal/privacy` affiche l'app React au lieu de répondre | Vérifiez que votre reverse proxy transmet bien `/api/banking/` et `/legal/` au conteneur `pillar-budget`, et videz le cache du Service Worker si vous venez de mettre à jour. |
| Le bouton « Connecter une banque » n'apparaît pas | Vérifiez que `BANKING_ENABLED=true` est bien présent dans `.env.banking` et que `docker compose exec banking-sidecar npm run doctor` passe sans erreur. |

---

## 8. Sécurité, rotation de clé & RGPD

- **Rotation de `BANKING_ENCRYPTION_KEY`** :
  1. Sauvegardez `pb_data`.
  2. Déconnectez vos banques depuis Pillar Budget (les transactions existantes peuvent être conservées).
  3. Générez une nouvelle clé (`openssl rand -hex 32`), mettez à jour `.env.banking` et redémarrez `banking-sidecar`.
  4. Reconnectez vos banques : les comptes sont rattachés automatiquement via `identification_hash` sans doublon.
- **Déconnexion & suppression (RGPD)** : le bouton **Déconnecter** révoque la session chez Enable Banking (lorsque la banque le supporte) et vous permet de supprimer les opérations importées par la banque (`source=bank`) si vous le souhaitez.
- **Quotas bancaires** : les banques limitent généralement les appels automatiques à ~4 accès/jour/compte hors présence utilisateur (d'où la fréquence par défaut de 12h).
- **Signalement de faille** : consultez [`SECURITY.md`](../../SECURITY.md).
