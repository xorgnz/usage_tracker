import { isAbsolute, relative, resolve, sep } from 'node:path';
import { SessionDiscoveryStatus, SessionWarningCode, type SessionWarning } from '../../sessions/SessionDiscoveryViewModel';
import { ConversationParser } from '../conversations/ConversationParser';
import { ConversationRecord } from '../conversations/ConversationRecord';
import { ConversationSource } from '../conversations/ConversationSource';
import { SessionHistoryDAO } from '../history/SessionHistoryDAO';
import { IncrementalSessionJsonlReader } from '../sessions/IncrementalSessionJsonlReader';
import { SessionFileChange, type IncrementalSessionReader, type TrackedSessionFile } from '../sessions/IncrementalSessionRead';
import { SessionFileDAO } from '../sessions/SessionFileDAO';
import type { SessionDiscoveryResult } from '../sessions/SessionDiscoveryResult';
import { SessionFile } from '../sessions/SessionFile';
import { MonitoringFamilyEstimator } from './MonitoringFamilyEstimator';
import { MonitoringHistoryCapture } from './MonitoringHistoryCapture';
import { MonitoringSessionIdentity } from './MonitoringSessionIdentity';
import {
    MonitoringIssueKind, MonitoringSessionPresence, type MonitoringIssue, type MonitoringSessionState, type MonitoringSnapshot, type MonitoringUpdater
} from './MonitoringSnapshot';

/** Publishes one request-driven monitoring snapshot per refresh of a configured source. */
export class MonitoringCoordinator implements MonitoringUpdater
{
    private static readonly sources = new Map<string, MonitoringCoordinator>();

    readonly sourceDirectory: string;
    private readonly files: Pick<SessionFileDAO, 'discover'>;
    private readonly reader: IncrementalSessionReader;
    private readonly history: MonitoringHistoryCapture | undefined;
    private readonly parser = new ConversationParser();
    private readonly estimator = new MonitoringFamilyEstimator();
    private published: MonitoringSnapshot | null = null;
    private pending: Promise<MonitoringSnapshot> | null = null;

    static forSource(sourceDirectory: string, historyPath?: string): MonitoringCoordinator
    {
        const source = resolve(sourceDirectory);
        const database = historyPath === undefined ? null : resolve(historyPath);
        const key = JSON.stringify([source, database]);
        const existing = this.sources.get(key);
        if (existing !== undefined)
        {
            return existing;
        }

        const history = database === null ? undefined : new MonitoringHistoryCapture(source, () => SessionHistoryDAO.open(database));
        const coordinator = new MonitoringCoordinator(source, undefined, undefined, history);
        this.sources.set(key, coordinator);
        return coordinator;
    }

    constructor(
        sourceDirectory: string,
        files?: Pick<SessionFileDAO, 'discover'>,
        reader: IncrementalSessionReader = new IncrementalSessionJsonlReader(),
        history?: MonitoringHistoryCapture
    )
    {
        this.sourceDirectory = resolve(sourceDirectory);
        this.files = files ?? new SessionFileDAO(this.sourceDirectory);
        this.reader = reader;
        this.history = history;
    }

    refresh(): Promise<MonitoringSnapshot>
    {
        return this.pending ??= this.update().then(snapshot =>
        {
            this.published = snapshot;
            return snapshot;
        }).finally(() =>
        {
            this.pending = null;
        });
    }

    private async update(): Promise<MonitoringSnapshot>
    {
        const lastAttemptedAt = new Date();
        const prior = this.published;
        const generation = (prior?.generation ?? 0) + 1;
        const historyIssues: MonitoringIssue[] = [];
        let history = this.history;
        try
        {
            await history?.recover();
        }
        catch
        {
            history = undefined;
            historyIssues.push({ kind: MonitoringIssueKind.History, sessionKey: null, message: 'Cannot recover Session History. Capture will retry.' });
        }

        const discovery = await this.discover();
        const previous = new Map(prior?.sessions.map(session => [session.identity.key, session]));
        const sessions = new Map<string, MonitoringSessionState>();
        const discoveryWarnings = [...discovery.warnings];
        const failedDiscovery = discovery.status === SessionDiscoveryStatus.Failed;
        const files = failedDiscovery ? [] : [...discovery.sessions.flatMap(file => [file, ...file.subagents]), ...discovery.orphanSubagents];
        for (const file of files)
        {
            let identity: MonitoringSessionIdentity;
            try
            {
                identity = this.identity(file);
            }
            catch
            {
                discoveryWarnings.push({ code: SessionWarningCode.FileAccess, path: file.path, message: 'Session file has an invalid identity.' });
                continue;
            }
            if (!sessions.has(identity.key))
            {
                sessions.set(identity.key, await this.advance(file, identity, previous.get(identity.key), generation, lastAttemptedAt, history));
            }
        }

        // Keep the last observed status where discovery could not confirm absence.
        for (const [key, session] of previous)
        {
            if (sessions.has(key) || session.presence === MonitoringSessionPresence.Historical)
            {
                continue;
            }
            const issues = this.absenceIssues(discovery, discoveryWarnings, session.file.path, key);
            if (issues.length > 0)
            {
                const priorIssues = session.freshness.issues.filter(issue => issue.kind !== MonitoringIssueKind.Discovery);
                sessions.set(key, {
                    ...session, freshness: { ...session.freshness, lastAttemptedAt, stale: true, issues: [...priorIssues, ...issues] }
                });
            }
        }

        // Select the current committed revision only when live discovery did not supply the identity.
        for (const { identity, file, snapshot } of this.history?.retained() ?? [])
        {
            if (sessions.has(identity.key))
            {
                continue;
            }
            const priorSession = previous.get(identity.key);
            const issues = priorSession?.presence === MonitoringSessionPresence.Historical ? []
                : this.absenceIssues(discovery, discoveryWarnings, file.path, identity.key);
            const presence = issues.length === 0 ? MonitoringSessionPresence.Historical : MonitoringSessionPresence.Live;
            const retainedFile = priorSession?.tracked === snapshot ? priorSession.file : new SessionFile(file);
            sessions.set(identity.key, this.sessionState(retainedFile, identity, priorSession, snapshot, presence, [], issues, generation, lastAttemptedAt));
        }

        const related = this.associate(sessions, generation);
        const families = this.estimator.build(related, prior?.families ?? [], discoveryWarnings, generation, lastAttemptedAt, failedDiscovery);
        const warnings = [...discoveryWarnings, ...related.flatMap(session => session.conversation?.warnings ?? [])];
        historyIssues.push(...(this.history?.issues() ?? []));
        const issues = [...this.discoveryIssues(discoveryWarnings), ...families.flatMap(family => family.freshness.issues), ...historyIssues];
        const stale = failedDiscovery || issues.length > 0;
        const status = !failedDiscovery && (stale || warnings.length > 0) ? SessionDiscoveryStatus.Partial : discovery.status;
        return {
            sourceDirectory: this.sourceDirectory, generation, status, sessions: related, families, warnings,
            freshness: { lastAttemptedAt, lastSuccessfulAt: stale ? prior?.freshness.lastSuccessfulAt ?? null : new Date(), stale, issues }
        };
    }

    private async discover(): Promise<SessionDiscoveryResult>
    {
        try
        {
            return await this.files.discover();
        }
        catch
        {
            return { status: SessionDiscoveryStatus.Failed, sessions: [], orphanSubagents: [],
                warnings: [{ code: SessionWarningCode.DirectoryAccess, path: this.sourceDirectory, message: 'Cannot discover session files.' }] };
        }
    }

    private async advance(
        file: SessionFile,
        identity: MonitoringSessionIdentity,
        previous: MonitoringSessionState | undefined,
        generation: number,
        lastAttemptedAt: Date,
        history: MonitoringHistoryCapture | undefined
    ): Promise<MonitoringSessionState>
    {
        const priorTracked = previous?.tracked ?? null;
        const baseline = history ? history.baseline(identity) : priorTracked;
        const read = await this.reader.advance(file, baseline).catch(() => ({
            snapshot: previous?.tracked ?? null, change: SessionFileChange.Failed, attemptedAt: lastAttemptedAt,
            warnings: [{ code: SessionWarningCode.FileAccess, path: file.path, message: 'Cannot read the session file.' }]
        }));
        let tracked = read.change === SessionFileChange.Failed ? priorTracked ?? baseline : read.snapshot;
        if (baseline !== priorTracked && tracked !== null && priorTracked !== null && tracked !== priorTracked && tracked.generation <= priorTracked.generation)
        {
            // A retry can start from older committed progress while live monitoring is already ahead.
            tracked = { ...tracked, generation: priorTracked.generation + 1 };
        }

        if (history && tracked !== null && read.change !== SessionFileChange.Failed)
        {
            await history.capture(identity, file, tracked, read.change);
        }
        const issues: MonitoringIssue[] = [];
        if (read.change === SessionFileChange.Failed)
        {
            issues.push({ kind: MonitoringIssueKind.Read, sessionKey: identity.key, message: read.warnings[0]?.message ?? 'Cannot read the session file.' });
        }
        return this.sessionState(file, identity, previous, tracked, MonitoringSessionPresence.Live, read.warnings, issues, generation, lastAttemptedAt);
    }

    private sessionState(
        file: SessionFile,
        identity: MonitoringSessionIdentity,
        previous: MonitoringSessionState | undefined,
        tracked: TrackedSessionFile | null,
        presence: MonitoringSessionPresence,
        readWarnings: readonly SessionWarning[],
        issues: MonitoringIssue[],
        generation: number,
        lastAttemptedAt: Date
    ): MonitoringSessionState
    {
        const sameRead = tracked === previous?.tracked;
        let parsed = sameRead ? previous?.conversation?.parsed ?? null : null;
        let parsedFileGeneration = sameRead ? previous?.parsedFileGeneration ?? null : null;
        if (tracked !== null && (parsed === null || tracked.generation !== parsedFileGeneration))
        {
            try
            {
                const records = tracked.records.map(record => new ConversationRecord(
                    new ConversationSource(identity.conversation, record.lineNumber),
                    record.value
                ));
                parsed = this.parser.parse(identity.conversation, records);
                parsedFileGeneration = tracked.generation;
            }
            catch
            {
                issues.push({ kind: MonitoringIssueKind.Interpretation, sessionKey: identity.key, message: 'Cannot interpret the session records.' });
            }
        }

        const stale = issues.length > 0;
        const warnings = [...(tracked?.warnings ?? []), ...readWarnings];
        const parentKey = previous?.parentKey ?? null;
        const orphan = previous?.orphan ?? false;
        const changed = previous === undefined || !sameRead || presence !== previous.presence || parsed !== previous.conversation?.parsed
            || stale !== previous.conversation?.readFailed || JSON.stringify(warnings) !== JSON.stringify(previous.conversation?.warnings);
        return {
            file, identity, tracked, parsedFileGeneration, parentKey, orphan, presence, generation: changed ? generation : previous.generation,
            conversation: { file, parsed, readFailed: stale, deferredTrailingRecord: presence === MonitoringSessionPresence.Live
                && (tracked?.trailingBytes.length ?? 0) > 0, warnings, orphan },
            sourceUpdatedAt: tracked?.revision.modifiedAt ?? previous?.sourceUpdatedAt ?? file.modifiedAt,
            freshness: { lastAttemptedAt, lastSuccessfulAt: stale ? previous?.freshness.lastSuccessfulAt ?? tracked?.lastSuccessfulReadAt ?? null
                : presence === MonitoringSessionPresence.Historical ? tracked?.lastSuccessfulReadAt ?? null : new Date(), stale, issues }
        };
    }

    private associate(sessions: ReadonlyMap<string, MonitoringSessionState>, generation: number): MonitoringSessionState[]
    {
        const parents = new Map<string, string>();
        for (const [key, { file }] of sessions)
        {
            if (file.agentId === null)
            {
                parents.set(JSON.stringify([file.projectDirectory, file.sessionId]), key);
            }
        }
        return [...sessions.values()].map(session =>
        {
            const { file } = session;
            const parentKey = file.parentSessionId === null ? null : parents.get(JSON.stringify([file.projectDirectory, file.parentSessionId])) ?? null;
            const orphan = file.agentId !== null && parentKey === null;
            if (parentKey === session.parentKey && orphan === session.orphan)
            {
                return session;
            }
            const conversation = session.conversation === null ? null : { ...session.conversation, orphan };
            return { ...session, parentKey, orphan, conversation, generation };
        });
    }

    private blocksDiscovery(warning: SessionWarning, path: string): boolean
    {
        if (warning.code === SessionWarningCode.FileAccess)
        {
            return relative(warning.path, path) === '';
        }

        const descendant = relative(warning.path, path);
        return warning.code === SessionWarningCode.DirectoryAccess && !isAbsolute(descendant) && descendant !== '..' && !descendant.startsWith('..' + sep);
    }

    private absenceIssues(discovery: SessionDiscoveryResult, warnings: readonly SessionWarning[], path: string, key: string): MonitoringIssue[]
    {
        const failed = discovery.status === SessionDiscoveryStatus.Failed;
        const issues = this.discoveryIssues(failed ? warnings : warnings.filter(warning => this.blocksDiscovery(warning, path)), key);
        const coverageComplete = !failed && (discovery.coverageComplete ?? discovery.status === SessionDiscoveryStatus.Complete);
        if (issues.length === 0 && !coverageComplete)
        {
            issues.push({ kind: MonitoringIssueKind.Discovery, sessionKey: key, message: 'Cannot confirm whether the session file is still present.' });
        }
        return issues;
    }

    private discoveryIssues(warnings: readonly SessionWarning[], sessionKey: string | null = null): MonitoringIssue[]
    {
        return warnings.filter(warning => warning.code !== SessionWarningCode.MissingParent)
            .map(warning => ({ kind: MonitoringIssueKind.Discovery, sessionKey, message: warning.message }));
    }

    private identity(file: SessionFile): MonitoringSessionIdentity
    {
        return new MonitoringSessionIdentity(this.sourceDirectory, {
            projectDirectory: file.projectDirectory, sessionId: file.sessionId, agentId: file.agentId, filePath: file.path
        });
    }
}
