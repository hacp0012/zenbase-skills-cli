# `@hacp0012/zenbase-skills`

CLI Node.js officiel (zéro dépendance externe) permettant d'installer, mettre à jour, inspecter et désinstaller les **Agent Skills Zenbase** dans vos projets clients ou en global.

Compatible avec **Antigravity** (`.agents/skills`), **Claude Code** (`.claude/skills`), **Cursor** (`.cursor/skills`), **OpenAI Codex** (`.codex/skills`), **Windsurf** (`.windsurf/skills`), **GitHub Copilot** (`.github/skills`) ainsi que tout chemin personnalisé.

---

## Utilisation sans installation (recommandé — zéro résidu)

**Ne lancez pas `npm install`** dans vos projets (notamment **Flutter / Dart**, **PHP**, **Python**, **Go**, etc.) : utilisez directement **`npx`** pour exécuter le CLI de manière temporaire sans créer de dossier `node_modules/`, `package.json` ni `package-lock.json` dans votre projet :

```bash
# Assistant interactif (recommandé) — zéro fichier npm créé dans votre projet
npx -y @hacp0012/zenbase-skills
```

> **Astuce Flutter / projets non-Node.js :** `npx -y @hacp0012/zenbase-skills` télécharge et exécute le binaire dans le cache global temporaire de npm (`~/.npm/_npx`), puis écrit **uniquement** les fichiers `SKILL.md` dans `.agents/skills/` (ou `.claude/skills/`, `.cursor/skills/`, etc.).

### Nettoyage des résidus npm (`--clean` / `clean`)

Si `@hacp0012/zenbase-skills` avait été installé localement par erreur (via `npm i @hacp0012/zenbase-skills`) dans un projet Flutter ou non-Node.js :

```bash
# Installer les skills puis supprimer automatiquement node_modules, package.json et package-lock.json
npx -y @hacp0012/zenbase-skills --all --agents antigravity --clean --yes

# Ou nettoyer uniquement les résidus npm locaux à tout moment
npx -y @hacp0012/zenbase-skills clean --yes
```

- Dans un **projet non-Node.js** (où `package.json` ne contient que `@hacp0012/zenbase-skills`), `clean` / `--clean` supprime proprement `node_modules/`, `package.json` et `package-lock.json`.
- Dans un **vrai projet Node.js** (contenant d'autres dépendances ou des scripts), `package.json`, `package-lock.json` et vos autres paquets sont **préservés** : seul `@hacp0012/zenbase-skills` est retiré.
- En mode interactif, si des résidus locaux sont détectés après installation, le CLI vous propose automatiquement de les nettoyer.

## Utilisation rapide

### 1. Mode interactif (recommandé)

```bash
npx -y @hacp0012/zenbase-skills
```

L'assistant interactif vous guide étape par étape (navigation aux flèches `↑`/`↓`, sélection multiple avec `Espace`, tout sélectionner avec `a`, validation avec `Entrée`) :

1. **Détection automatique** des assistants IA déjà configurés dans votre projet.
2. **Portée d'installation** : projet courant (`./`, partageable via Git) ou global utilisateur (`~/`).
3. **Sélection des assistants IA cibles** (et/ou chemin personnalisé).
4. **Sélection des Skills Zenbase** à installer, avec indicateur d'état (`[déjà à jour]`, `[mise à jour dispo]`).
5. **Gestion des conflits** si un skill existe déjà avec des modifications locales.
6. **Récapitulatif et confirmation** avant écriture.

### 2. Mode direct / automatisé (CI, scripts, onboarding rapide)

```bash
# Installer tous les skills pour Antigravity et Claude Code sans interaction
npx @hacp0012/zenbase-skills --all --agents antigravity,claude --yes

# Installer une sélection précise dans un dossier personnalisé
npx @hacp0012/zenbase-skills --skills zenbase-sdk-integration,zenbase-realtime-push --dir .agents/skills --yes

# Simuler une installation sans écrire de fichiers
npx @hacp0012/zenbase-skills --all --agents cursor --dry-run --yes

# Lister le catalogue disponible (texte ou JSON)
npx @hacp0012/zenbase-skills list
npx @hacp0012/zenbase-skills list --json

# Vérifier l'état des skills installés / obsolètes dans le projet
npx @hacp0012/zenbase-skills status

# Désinstaller proprement des skills Zenbase (sans toucher aux autres skills)
npx @hacp0012/zenbase-skills uninstall --skills zenbase-mcp-workflow --agents antigravity --yes
```

---

## Skills inclus dans le package

| Slug                      | Rôle                                                                                                                              |
| :------------------------ | :-------------------------------------------------------------------------------------------------------------------------------- |
| `zenbase-sdk-integration` | Intégration `@hacp0012/zenbase-sdk` (JS/TS/Node/Web, séparation `zb_pub_`/`zb_sec_`, CRUD JSON1, Auth, Storage, `ZenbaseBlob`)    |
| `zenbase-web-functions`   | Web Functions Serverless JS (`worker_threads`) & PHP 8.5 (`event`, `context`, sandbox 5 s, déploiement MCP)                       |
| `zenbase-mcp-workflow`    | Workflow opérationnel du serveur MCP `zenbase-app` (découverte `zenbase://`, permissions granulaires, sécurité)                   |
| `zenbase-realtime-push`   | Zenbase Realtime (WS/SSE, DB Events, Presence, Broadcast) et Zenbase Push souverain (VAPID, Flutter/Dart, Topics, `zb_push_key_`) |

---

## Options CLI complètes

| Option                      | Description                                                                                  |
| :-------------------------- | :------------------------------------------------------------------------------------------- |
| `-i, --interactive`         | Force le mode assistant interactif                                                           |
| `-y, --yes`                 | Accepte automatiquement sans demande de confirmation                                         |
| `-a, --all`                 | Sélectionne tous les skills du catalogue                                                     |
| `-s, --skills <slugs>`      | Liste de skills séparés par virgules                                                         |
| `-t, --agents <ids>`        | Assistants cibles : `antigravity`, `claude`, `cursor`, `codex`, `windsurf`, `copilot`, `all` |
| `-d, --dir <chemin>`        | Répertoire de destination personnalisé                                                       |
| `--cwd <chemin>`            | Racine du projet cible (défaut : répertoire courant)                                         |
| `--scope <project\|global>` | Installation dans le projet (`./`) ou globale (`~/`)                                         |
| `-g, --global`              | Raccourci pour `--scope global`                                                              |
| `-f, --overwrite`           | Met à jour / écrase les skills existants sans demander                                       |
| `--skip-existing`           | Conserve les skills existants intacts                                                        |
| `--clean`                   | Nettoie les résidus npm locaux après installation (`node_modules`, `package.json`, lock)     |
| `--no-clean`                | Ne propose pas le nettoyage automatique en fin d'installation interactive                    |
| `--dry-run`                 | Affiche les actions prévues sans modifier le disque                                          |
| `--source <dossier>`        | Charge un catalogue local de skills personnalisé                                             |
| `--json`                    | Sortie JSON structurée                                                                       |
| `-v, --version`             | Affiche la version du CLI                                                                    |
| `-h, --help`                | Affiche l'aide complète                                                                      |

---

## API Programmatique Node.js

```ts
import {
    discoverSkills,
    installSkills,
    resolveAgentDestination,
} from "@hacp0012/zenbase-skills";

const skills = discoverSkills();
const target = resolveAgentDestination("antigravity", process.cwd(), "project");

const results = await installSkills({
    skills,
    targets: [target],
    conflictStrategy: "overwrite",
});
```

---

## Développement & Publication (monorepo Zenbase)

Les skills canoniques sont maintenus dans `resources/skills/` à la racine de Zenbase. La commande `build` synchronise automatiquement `resources/skills/*` dans `sdks/skills-cli/skills/` avant de compiler TypeScript :

```bash
npm --prefix sdks/skills-cli run build
npm --prefix sdks/skills-cli test
npm --prefix sdks/skills-cli publish --access public
```
