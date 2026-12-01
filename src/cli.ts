#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';
import { ansi, printBanner } from './ansi.js';
import { parseCliArgs } from './args.js';
import {
    AGENT_TARGETS,
    detectExistingAgents,
    discoverSkills,
    getPackageVersion,
    resolveAgentDestination,
    resolveCustomDestination,
} from './catalog.js';
import {
    CLI_PACKAGE_NAME,
    cleanNpmArtifacts,
    inspectNpmArtifacts,
} from './cleanup.js';
import {
    inspectInstalledSkills,
    installSkills,
    uninstallSkills,
} from './installer.js';
import {
    confirmPrompt,
    multiSelectPrompt,
    PromptCancelledError,
    selectPrompt,
    textPrompt,
} from './prompts.js';
import type {
    BuiltinAgentId,
    CleanNpmResult,
    ConflictStrategy,
    DestinationTarget,
    InstallActionResult,
    InstallScope,
    ParsedCliArgs,
    SkillMetadata,
} from './types.js';

const BUILTIN_AGENT_IDS = new Set<string>(AGENT_TARGETS.map((a) => a.id));

function printHelp(): void {
    const version = getPackageVersion();
    printBanner(version);

    console.log(`${ansi.bold('USAGE')}`);
    console.log(`  ${ansi.emerald('npx @hacp0012/zenbase-skills')} ${ansi.dim('[commande] [options]')}`);
    console.log(`  ${ansi.emerald('zenbase-skills')} ${ansi.dim('[commande] [options]')}`);
    console.log('');
    console.log(`${ansi.bold('COMMANDES')}`);
    console.log(`  ${ansi.cyan('install')} ${ansi.dim('(défaut)')}  Lance l'assistant interactif ou installe directement les skills`);
    console.log(`  ${ansi.cyan('list')}              Affiche le catalogue complet des skills disponibles`);
    console.log(`  ${ansi.cyan('status')}            Vérifie les skills installés / à mettre à jour dans le projet`);
    console.log(`  ${ansi.cyan('uninstall')}         Supprime proprement des skills Zenbase installés`);
    console.log(`  ${ansi.cyan('clean')}             Supprime les résidus npm locaux (node_modules, package.json, package-lock.json)`);
    console.log(`  ${ansi.cyan('help')}              Affiche cette aide`);
    console.log('');
    console.log(`${ansi.bold('OPTIONS')}`);
    console.log(`  ${ansi.cyan('-i, --interactive')}         Force le mode assistant interactif`);
    console.log(`  ${ansi.cyan('-y, --yes')}                 Mode automatique (sans confirmation)`);
    console.log(`  ${ansi.cyan('-a, --all')}                 Sélectionne tous les skills disponibles`);
    console.log(`  ${ansi.cyan('-s, --skills <slugs>')}      Liste de skills séparés par virgules`);
    console.log(`  ${ansi.cyan('-t, --agents <ids>')}        Agents cibles : ${AGENT_TARGETS.map((a) => a.id).join(', ')}, all`);
    console.log(`  ${ansi.cyan('-d, --dir <chemin>')}        Dossier personnalisé (ex: .my-agent/skills)`);
    console.log(`  ${ansi.cyan('--cwd <chemin>')}            Racine du projet cible (défaut: dossier courant)`);
    console.log(`  ${ansi.cyan('--scope <project|global>')}  Portée projet (./) ou utilisateur (~/)`);
    console.log(`  ${ansi.cyan('-g, --global')}              Raccourci pour --scope global`);
    console.log(`  ${ansi.cyan('-f, --overwrite')}           Écrase les skills existants sans demander`);
    console.log(`  ${ansi.cyan('--skip-existing')}           Conserve les skills existants intacts`);
    console.log(`  ${ansi.cyan('--clean')}                   Nettoie les résidus npm locaux après installation (projets Flutter/non-Node)`);
    console.log(`  ${ansi.cyan('--no-clean')}                Ne propose pas le nettoyage automatique après installation`);
    console.log(`  ${ansi.cyan('--dry-run')}                 Simule les opérations sans écrire sur le disque`);
    console.log(`  ${ansi.cyan('--source <dossier>')}        Utilise un catalogue local de skills personnalisé`);
    console.log(`  ${ansi.cyan('--json')}                    Sortie JSON exploitable par scripts / CI`);
    console.log(`  ${ansi.cyan('-v, --version')}             Affiche la version du CLI`);
    console.log('');
    console.log(`${ansi.bold('EXEMPLES')}`);
    console.log(`  ${ansi.dim('# Exécution temporaire zéro résidu (recommandé pour Flutter, PHP, Python...)')}`);
    console.log(`  npx -y @hacp0012/zenbase-skills`);
    console.log('');
    console.log(`  ${ansi.dim('# Installer tous les skills puis nettoyer d’éventuels résidus npm locaux')}`);
    console.log(`  npx -y @hacp0012/zenbase-skills --all --agents antigravity,claude --clean --yes`);
    console.log('');
    console.log(`  ${ansi.dim('# Nettoyer un projet pollué par "npm i @hacp0012/zenbase-skills"')}`);
    console.log(`  npx -y @hacp0012/zenbase-skills clean --yes`);
    console.log('');
    console.log(`  ${ansi.dim('# Vérifier l’état d’installation dans le projet courant')}`);
    console.log(`  npx -y @hacp0012/zenbase-skills status`);
    console.log('');
}

function validateAndFilterSkills(catalog: SkillMetadata[], requested: string[]): SkillMetadata[] {
    const bySlug = new Map(catalog.map((s) => [s.slug, s]));
    const unknown = requested.filter((slug) => !bySlug.has(slug));

    if (unknown.length > 0) {
        const available = catalog.map((s) => s.slug).join(', ');
        throw new Error(
            `Skill(s) introuvable(s) : ${unknown.join(', ')}.\nSkills disponibles : ${available}`,
        );
    }

    return requested.map((slug) => bySlug.get(slug)!);
}

function resolveDestinationsFromArgs(
    agentArgs: string[],
    customDirs: string[],
    cwd: string,
    scope: InstallScope,
): DestinationTarget[] {
    const targets: DestinationTarget[] = [];
    const seenPaths = new Set<string>();

    const addTarget = (target: DestinationTarget): void => {
        const key = path.resolve(target.baseDir).toLowerCase();
        if (!seenPaths.has(key)) {
            seenPaths.add(key);
            targets.push(target);
        }
    };

    const expandedAgents: BuiltinAgentId[] = [];
    for (const raw of agentArgs) {
        if (raw === 'all' || raw === '*') {
            for (const agent of AGENT_TARGETS) {
                expandedAgents.push(agent.id);
            }
            continue;
        }

        if (!BUILTIN_AGENT_IDS.has(raw)) {
            const validList = [...AGENT_TARGETS.map((a) => a.id), 'all'].join(', ');
            throw new Error(`Agent cible inconnu : "${raw}". Valeurs acceptées : ${validList}`);
        }

        expandedAgents.push(raw as BuiltinAgentId);
    }

    for (const agentId of expandedAgents) {
        addTarget(resolveAgentDestination(agentId, cwd, scope));
    }

    for (const dir of customDirs) {
        addTarget(resolveCustomDestination(dir, cwd));
    }

    return targets;
}

function formatRelOrAbs(targetPath: string, cwd: string): string {
    const rel = path.relative(cwd, targetPath);
    if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) {
        return rel.replace(/\\/g, '/');
    }
    return targetPath;
}

function printInstallSummary(results: InstallActionResult[], cwd: string, dryRun: boolean): void {
    console.log('');
    const heading = dryRun
        ? ansi.bold(ansi.yellow('Simulation terminée (--dry-run) — aucun fichier écrit'))
        : ansi.bold(ansi.emerald('Installation terminée'));
    console.log(`  ${heading}`);
    console.log('');

    const statusBadge = (status: InstallActionResult['status']): string => {
        switch (status) {
            case 'installed':
                return ansi.emerald('✔ installé   ');
            case 'updated':
                return ansi.cyan('↻ mis à jour ');
            case 'identical':
                return ansi.dim('= déjà à jour');
            case 'skipped':
                return ansi.yellow('↷ ignoré     ');
            case 'would-install':
                return ansi.emerald('~ installer  ');
            case 'would-update':
                return ansi.cyan('~ mettreàjour');
        }
    };

    for (const item of results) {
        const displayPath = formatRelOrAbs(item.destinationDir, cwd);
        console.log(
            `  ${statusBadge(item.status)}  ${ansi.bold(item.skill)}  ${ansi.dim('→')}  ${ansi.dim(displayPath)}`,
        );
    }

    const installed = results.filter((r) => r.status === 'installed' || r.status === 'would-install').length;
    const updated = results.filter((r) => r.status === 'updated' || r.status === 'would-update').length;
    const identical = results.filter((r) => r.status === 'identical').length;
    const skipped = results.filter((r) => r.status === 'skipped').length;

    console.log('');
    console.log(
        `  ${ansi.dim('Résumé :')} ${ansi.emerald(`${installed} installé(s)`)}, ${ansi.cyan(`${updated} mis à jour`)}, ${ansi.dim(`${identical} déjà à jour`)}, ${ansi.yellow(`${skipped} ignoré(s)`)}`,
    );
    console.log('');
}

function printCleanupSummary(cleanup: CleanNpmResult, cwd: string): void {
    if (cleanup.actions.length === 0) {
        return;
    }

    const heading = cleanup.dryRun
        ? ansi.bold(ansi.yellow('Simulation nettoyage npm (--dry-run)'))
        : ansi.bold(ansi.emerald('Nettoyage des résidus npm terminé'));
    console.log(`  ${heading}`);

    for (const action of cleanup.actions) {
        const badge =
            action.status === 'removed'
                ? ansi.red('✖ supprimé    ')
                : action.status === 'updated'
                  ? ansi.cyan('↻ nettoyé     ')
                  : action.status === 'would-remove'
                    ? ansi.yellow('~ supprimer   ')
                    : ansi.yellow('~ nettoyer    ');
        console.log(`  ${badge}  ${ansi.dim(formatRelOrAbs(action.path, cwd))}`);
    }
    console.log('');
}

async function handleClean(args: ParsedCliArgs): Promise<void> {
    if (!args.json) {
        printBanner(getPackageVersion());
    }

    const inspection = inspectNpmArtifacts(args.cwd);

    if (inspection.mode === 'none') {
        if (args.json) {
            console.log(
                JSON.stringify(
                    {
                        cwd: inspection.cwd,
                        mode: 'none',
                        dryRun: args.dryRun,
                        actions: [],
                    },
                    null,
                    2,
                ),
            );
            return;
        }
        console.log(`  ${ansi.dim(`Aucun résidu npm de ${CLI_PACKAGE_NAME} détecté dans ${args.cwd}.`)}`);
        console.log('');
        return;
    }

    if (!args.yes && !args.json) {
        const summaryMsg =
            inspection.mode === 'full-remove'
                ? `Supprimer node_modules/, package.json et package-lock.json générés uniquement pour ${CLI_PACKAGE_NAME} ?`
                : `Retirer uniquement ${CLI_PACKAGE_NAME} de package.json et node_modules/ (sans toucher aux autres dépendances) ?`;

        const confirmed = await confirmPrompt({
            message: summaryMsg,
            defaultValue: true,
        });
        if (!confirmed) {
            throw new PromptCancelledError();
        }
    }

    const result = cleanNpmArtifacts({
        cwd: args.cwd,
        dryRun: args.dryRun,
    });

    if (args.json) {
        console.log(JSON.stringify(result, null, 2));
        return;
    }

    printCleanupSummary(result, args.cwd);
}

async function handleList(args: ParsedCliArgs, catalog: SkillMetadata[]): Promise<void> {
    if (args.json) {
        console.log(
            JSON.stringify(
                {
                    version: getPackageVersion(),
                    count: catalog.length,
                    skills: catalog.map((s) => ({
                        slug: s.slug,
                        title: s.title,
                        summary: s.summary,
                        description: s.description,
                        files: s.fileCount,
                    })),
                    agents: AGENT_TARGETS.map((a) => ({
                        id: a.id,
                        name: a.name,
                        projectDir: a.projectDir,
                        globalDir: `~/${a.globalDir}`,
                    })),
                },
                null,
                2,
            ),
        );
        return;
    }

    printBanner(getPackageVersion());
    console.log(`  ${ansi.bold(`Catalogue des Skills Zenbase (${catalog.length})`)}`);
    console.log('');

    for (const skill of catalog) {
        console.log(`  ${ansi.emerald('●')} ${ansi.bold(skill.slug)} ${ansi.dim(`— ${skill.title}`)}`);
        console.log(`    ${ansi.dim(skill.summary)}`);
        console.log('');
    }

    console.log(`  ${ansi.bold('Assistants IA pris en charge :')}`);
    for (const agent of AGENT_TARGETS) {
        console.log(
            `  ${ansi.cyan(agent.id.padEnd(13))} ${agent.name.padEnd(30)} ${ansi.dim(agent.projectDir)}`,
        );
    }
    console.log('');
}

async function handleStatus(args: ParsedCliArgs, catalog: SkillMetadata[]): Promise<void> {
    const targets =
        args.agents.length > 0 || args.customDirs.length > 0
            ? resolveDestinationsFromArgs(args.agents, args.customDirs, args.cwd, args.scope)
            : AGENT_TARGETS.map((agent) => resolveAgentDestination(agent.id, args.cwd, args.scope));

    const inspected = inspectInstalledSkills(catalog, targets);

    if (args.json) {
        console.log(
            JSON.stringify(
                {
                    cwd: args.cwd,
                    scope: args.scope,
                    targets: inspected,
                },
                null,
                2,
            ),
        );
        return;
    }

    printBanner(getPackageVersion());
    console.log(
        `  ${ansi.bold('État des Skills Zenbase')} ${ansi.dim(`(${args.scope === 'global' ? 'global ~/' : args.cwd})`)}`,
    );
    console.log('');

    let anyInstalled = false;

    for (const target of inspected) {
        const installedEntries = Object.entries(target.skills).filter(([, st]) => st !== 'missing');
        if (installedEntries.length === 0 && !target.exists) {
            continue;
        }

        anyInstalled = true;
        console.log(
            `  ${ansi.bold(target.targetLabel)} ${ansi.dim(`(${formatRelOrAbs(target.baseDir, args.cwd)})`)}`,
        );

        for (const skill of catalog) {
            const st = target.skills[skill.slug] ?? 'missing';
            const badge =
                st === 'up-to-date'
                    ? ansi.emerald('✔ à jour          ')
                    : st === 'outdated'
                      ? ansi.yellow('↻ mise à jour disp')
                      : ansi.dim('· non installé    ');
            console.log(`    ${badge}  ${skill.slug}`);
        }
        console.log('');
    }

    if (!anyInstalled) {
        console.log(`  ${ansi.dim('Aucun skill Zenbase détecté dans les répertoires standards.')}`);
        console.log(
            `  ${ansi.dim('Lancez')} ${ansi.emerald('npx @hacp0012/zenbase-skills')} ${ansi.dim('pour les installer.')}`,
        );
        console.log('');
    }
}

async function handleInstall(args: ParsedCliArgs, catalog: SkillMetadata[]): Promise<void> {
    const hasAutomatedFlags =
        args.yes ||
        args.all ||
        args.skills.length > 0 ||
        args.agents.length > 0 ||
        args.customDirs.length > 0;

    const useInteractive = args.interactive || (!args.yes && !hasAutomatedFlags);

    if (!args.json) {
        printBanner(getPackageVersion());
    }

    let scope: InstallScope = args.scope;
    let destinations: DestinationTarget[] = [];
    let selectedSkills: SkillMetadata[] = [];
    let conflictStrategy: ConflictStrategy = args.conflict ?? (args.yes ? 'overwrite' : 'prompt');

    if (!useInteractive && args.yes) {
        // Direct / automated installation mode
        selectedSkills =
            args.all || args.skills.length === 0
                ? catalog
                : validateAndFilterSkills(catalog, args.skills);

        if (args.agents.length > 0 || args.customDirs.length > 0) {
            destinations = resolveDestinationsFromArgs(args.agents, args.customDirs, args.cwd, scope);
        } else {
            const detected = detectExistingAgents(args.cwd);
            const fallbackAgents: BuiltinAgentId[] =
                detected.length > 0 ? detected : ['antigravity'];
            destinations = fallbackAgents.map((id) => resolveAgentDestination(id, args.cwd, scope));
        }
    } else {
        // Interactive wizard (reuses any partial flags already supplied on CLI)
        const detectedAgents = detectExistingAgents(args.cwd);

        if (!args.json) {
            console.log(`  ${ansi.dim('Projet cible :')} ${ansi.cyan(args.cwd)}`);
            if (detectedAgents.length > 0) {
                console.log(
                    `  ${ansi.dim('Détecté(s)   :')} ${ansi.emerald(detectedAgents.join(', '))}`,
                );
            }
            console.log('');
        }

        // Step 1: Scope (skip if explicit --dir or --scope global already given)
        if (args.customDirs.length === 0 && args.scope === 'project' && args.agents.length === 0) {
            scope = await selectPrompt<InstallScope>({
                message: 'Où souhaitez-vous installer les skills ?',
                choices: [
                    {
                        value: 'project',
                        label: 'Dans ce projet (recommandé)',
                        hint: 'Partageable avec votre équipe via Git (ex: .agents/skills/)',
                    },
                    {
                        value: 'global',
                        label: 'En global pour votre utilisateur',
                        hint: 'Disponible dans tous vos projets (ex: ~/.agents/skills/)',
                    },
                ],
                defaultIndex: 0,
            });
        }

        // Step 2: Target AI agents / custom paths
        if (args.agents.length > 0 || args.customDirs.length > 0) {
            destinations = resolveDestinationsFromArgs(args.agents, args.customDirs, args.cwd, scope);
        } else {
            const defaultSelected = new Set<string>(
                detectedAgents.length > 0 ? detectedAgents : ['antigravity'],
            );

            const pickedAgentValues = await multiSelectPrompt<string>({
                message: 'Pour quel(s) assistant(s) IA installer les skills ?',
                choices: [
                    ...AGENT_TARGETS.map((agent) => ({
                        value: agent.id,
                        label: agent.name,
                        badge: detectedAgents.includes(agent.id)
                            ? ansi.emerald('[détecté]')
                            : undefined,
                        hint: scope === 'global' ? `~/${agent.globalDir}` : agent.projectDir,
                        selected: defaultSelected.has(agent.id),
                    })),
                    {
                        value: '__custom__',
                        label: 'Chemin personnalisé…',
                        hint: 'Spécifier un dossier cible libre',
                        selected: false,
                    },
                ],
                minSelected: 1,
            });

            const builtinPicked = pickedAgentValues.filter((v) => v !== '__custom__');
            const customPicked: string[] = [];

            if (pickedAgentValues.includes('__custom__')) {
                const customPath = await textPrompt({
                    message: 'Chemin du dossier cible pour les skills',
                    defaultValue: '.agents/skills',
                    validate: (val) => (val.trim().length === 0 ? 'Veuillez saisir un chemin valide.' : null),
                });
                customPicked.push(customPath);
            }

            destinations = resolveDestinationsFromArgs(builtinPicked, customPicked, args.cwd, scope);
        }

        // Inspect existing state across chosen destinations to enrich skill badges
        const existingStatuses = inspectInstalledSkills(catalog, destinations);

        // Step 3: Choose skills
        if (args.all) {
            selectedSkills = catalog;
        } else if (args.skills.length > 0) {
            selectedSkills = validateAndFilterSkills(catalog, args.skills);
        } else {
            const skillSlugs = await multiSelectPrompt<string>({
                message: 'Quels Skills Zenbase souhaitez-vous installer ?',
                choices: catalog.map((skill) => {
                    const states = existingStatuses.map((t) => t.skills[skill.slug] ?? 'missing');
                    const hasOutdated = states.includes('outdated');
                    const allUpToDate = states.length > 0 && states.every((st) => st === 'up-to-date');

                    const badge = hasOutdated
                        ? ansi.yellow('[mise à jour dispo]')
                        : allUpToDate
                          ? ansi.dim('[déjà à jour]')
                          : undefined;

                    return {
                        value: skill.slug,
                        label: `${skill.slug} — ${skill.title}`,
                        badge,
                        hint: skill.summary,
                        selected: true,
                    };
                }),
                minSelected: 1,
            });

            selectedSkills = validateAndFilterSkills(catalog, skillSlugs);
        }

        // Step 4: Conflict handling (only if at least one destination already has a differing version)
        if (args.conflict === null) {
            const hasDiffConflict = destinations.some((target) =>
                selectedSkills.some((skill) => {
                    const dest = path.join(target.baseDir, skill.slug);
                    if (!fs.existsSync(dest)) {
                        return false;
                    }
                    const targetInspection = existingStatuses.find(
                        (item) => item.targetId === target.id,
                    );
                    return targetInspection?.skills[skill.slug] === 'outdated';
                }),
            );

            if (hasDiffConflict) {
                conflictStrategy = await selectPrompt<ConflictStrategy>({
                    message: 'Certains skills existent déjà avec des différences. Que faire ?',
                    choices: [
                        {
                            value: 'overwrite',
                            label: 'Mettre à jour (écraser les fichiers existants)',
                            hint: 'Recommandé pour récupérer la dernière version Zenbase',
                        },
                        {
                            value: 'skip',
                            label: 'Ignorer les skills existants',
                            hint: 'Conserve vos modifications locales intactes',
                        },
                        {
                            value: 'prompt',
                            label: 'Demander pour chaque skill en conflit',
                        },
                    ],
                    defaultIndex: 0,
                });
            } else {
                conflictStrategy = 'overwrite';
            }
        }

        // Step 5: Confirmation recap
        if (!args.yes) {
            console.log('');
            console.log(`  ${ansi.bold('Récapitulatif :')}`);
            console.log(
                `    ${ansi.dim('Skills       :')} ${ansi.emerald(selectedSkills.map((s) => s.slug).join(', '))}`,
            );
            console.log(
                `    ${ansi.dim('Destinations :')} ${ansi.cyan(destinations.map((d) => formatRelOrAbs(d.baseDir, args.cwd)).join(', '))}`,
            );
            if (args.dryRun) {
                console.log(`    ${ansi.dim('Mode         :')} ${ansi.yellow('Simulation (--dry-run)')}`);
            }
            console.log('');

            const confirmed = await confirmPrompt({
                message: 'Confirmer l’installation ?',
                defaultValue: true,
            });

            if (!confirmed) {
                throw new PromptCancelledError();
            }
        }
    }

    const results = await installSkills({
        skills: selectedSkills,
        targets: destinations,
        conflictStrategy,
        dryRun: args.dryRun,
        onConflictPrompt: async (skill, target) => {
            return await confirmPrompt({
                message: `Remplacer "${skill.slug}" dans ${target.label} ?`,
                defaultValue: true,
            });
        },
    });

    let cleanupResult: CleanNpmResult | null = null;

    if (args.clean) {
        cleanupResult = cleanNpmArtifacts({
            cwd: args.cwd,
            dryRun: args.dryRun,
        });
    } else if (!args.yes && !args.json && !args.noClean) {
        const inspection = inspectNpmArtifacts(args.cwd);
        if (inspection.mode !== 'none') {
            const promptMsg =
                inspection.mode === 'full-remove'
                    ? `Des résidus npm locaux (node_modules, package.json, package-lock.json) de ${CLI_PACKAGE_NAME} ont été détectés. Les supprimer pour garder ce projet propre ?`
                    : `${CLI_PACKAGE_NAME} est installé dans les dépendances locales. Le retirer de package.json et node_modules/ ?`;

            const shouldClean = await confirmPrompt({
                message: promptMsg,
                defaultValue: inspection.mode === 'full-remove',
            });

            if (shouldClean) {
                cleanupResult = cleanNpmArtifacts({
                    cwd: args.cwd,
                    dryRun: args.dryRun,
                });
            }
        }
    }

    if (args.json) {
        console.log(
            JSON.stringify(
                {
                    dryRun: args.dryRun,
                    scope,
                    results,
                    ...(cleanupResult ? { cleanup: cleanupResult } : {}),
                },
                null,
                2,
            ),
        );
        return;
    }

    printInstallSummary(results, args.cwd, args.dryRun);
    if (cleanupResult) {
        printCleanupSummary(cleanupResult, args.cwd);
    }
}

async function handleUninstall(args: ParsedCliArgs, catalog: SkillMetadata[]): Promise<void> {
    if (!args.json) {
        printBanner(getPackageVersion());
    }

    const allKnownSlugs = catalog.map((s) => s.slug);
    let destinations: DestinationTarget[];
    let skillSlugs: string[];

    if (args.agents.length > 0 || args.customDirs.length > 0) {
        destinations = resolveDestinationsFromArgs(args.agents, args.customDirs, args.cwd, args.scope);
    } else if (args.yes) {
        destinations = AGENT_TARGETS.map((a) => resolveAgentDestination(a.id, args.cwd, args.scope));
    } else {
        const inspected = inspectInstalledSkills(
            catalog,
            AGENT_TARGETS.map((a) => resolveAgentDestination(a.id, args.cwd, args.scope)),
        ).filter((item) => Object.values(item.skills).some((st) => st !== 'missing'));

        if (inspected.length === 0) {
            console.log(`  ${ansi.dim('Aucun skill Zenbase installé à supprimer.')}`);
            console.log('');
            return;
        }

        const picked = await multiSelectPrompt<string>({
            message: 'Depuis quel(s) assistant(s) supprimer les skills Zenbase ?',
            choices: inspected.map((item) => ({
                value: item.targetId,
                label: item.targetLabel,
                hint: formatRelOrAbs(item.baseDir, args.cwd),
                selected: true,
            })),
            minSelected: 1,
        });

        destinations = resolveDestinationsFromArgs(picked, [], args.cwd, args.scope);
    }

    if (args.all) {
        skillSlugs = allKnownSlugs;
    } else if (args.skills.length > 0) {
        skillSlugs = validateAndFilterSkills(catalog, args.skills).map((s) => s.slug);
    } else if (args.yes) {
        skillSlugs = allKnownSlugs;
    } else {
        skillSlugs = await multiSelectPrompt<string>({
            message: 'Quels Skills Zenbase souhaitez-vous désinstaller ?',
            choices: catalog.map((s) => ({
                value: s.slug,
                label: `${s.slug} — ${s.title}`,
                selected: true,
            })),
            minSelected: 1,
        });
    }

    if (!args.yes) {
        const confirmed = await confirmPrompt({
            message: `Supprimer ${skillSlugs.length} skill(s) dans ${destinations.length} destination(s) ?`,
            defaultValue: false,
        });
        if (!confirmed) {
            throw new PromptCancelledError();
        }
    }

    const results = uninstallSkills({
        skillSlugs,
        targets: destinations,
        dryRun: args.dryRun,
    });

    if (args.json) {
        console.log(JSON.stringify({ dryRun: args.dryRun, results }, null, 2));
        return;
    }

    console.log('');
    for (const item of results) {
        const badge =
            item.status === 'removed'
                ? ansi.red('✖ supprimé    ')
                : item.status === 'would-remove'
                  ? ansi.yellow('~ supprimer   ')
                  : ansi.dim('· absent      ');
        console.log(
            `  ${badge}  ${ansi.bold(item.skill)}  ${ansi.dim('→')}  ${ansi.dim(formatRelOrAbs(item.destinationDir, args.cwd))}`,
        );
    }
    console.log('');
}

async function main(): Promise<void> {
    const args = parseCliArgs(process.argv.slice(2));

    if (args.unknownFlags.length > 0) {
        console.error(
            `${ansi.red('Erreur :')} option(s) inconnue(s) : ${args.unknownFlags.join(', ')}\nUtilisez ${ansi.cyan('--help')} pour consulter la liste des options.`,
        );
        process.exit(1);
    }

    if (args.command === 'version') {
        console.log(getPackageVersion());
        return;
    }

    if (args.command === 'help') {
        printHelp();
        return;
    }

    if (args.command === 'clean') {
        await handleClean(args);
        return;
    }

    const catalog = discoverSkills(args.sourceDir ?? undefined);
    if (catalog.length === 0) {
        throw new Error('Aucun skill valide (SKILL.md) trouvé dans le catalogue.');
    }

    switch (args.command) {
        case 'list':
            await handleList(args, catalog);
            break;
        case 'status':
            await handleStatus(args, catalog);
            break;
        case 'uninstall':
            await handleUninstall(args, catalog);
            break;
        case 'install':
            await handleInstall(args, catalog);
            break;
    }
}

main().catch((error: unknown) => {
    if (error instanceof PromptCancelledError) {
        console.log(`\n  ${ansi.yellow('↷')} ${ansi.dim(error.message)}\n`);
        process.exit(0);
    }

    const message = error instanceof Error ? error.message : String(error);
    console.error(`\n  ${ansi.red('✖ Erreur :')} ${message}\n`);
    process.exit(1);
});
