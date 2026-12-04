import { SessionHistoryCapture, type SessionHistoryVersion } from '../history/SessionHistoryRevision';
import type { SessionHistoryDAO } from '../history/SessionHistoryDAO';
import { SessionFileChange, type TrackedSessionFile } from '../sessions/IncrementalSessionRead';
import type { SessionFile, SessionFileFields } from '../sessions/SessionFile';
import { MonitoringSessionIdentity } from './MonitoringSessionIdentity';
import { MonitoringIssueKind, type MonitoringIssue } from './MonitoringSnapshot';

type HistoryRepository = Pick<SessionHistoryDAO, 'recover' | 'capture'>;

interface CommittedSession extends SessionHistoryVersion
{
    readonly identity: MonitoringSessionIdentity;
    readonly file: SessionFileFields;
    readonly snapshot: TrackedSessionFile;
}

/** Owns the committed reader baselines for one source. */
export class MonitoringHistoryCapture
{
    private readonly sourceDirectory: string;
    private readonly openRepository: () => Promise<HistoryRepository>;
    private repository: HistoryRepository | null = null;
    private recovered = false;
    private committed = new Map<string, CommittedSession>();
    private readonly failedCaptures = new Set<string>();

    constructor(sourceDirectory: string, openRepository: () => Promise<HistoryRepository>)
    {
        this.sourceDirectory = sourceDirectory;
        this.openRepository = openRepository;
    }

    async recover(): Promise<void>
    {
        if (this.recovered)
        {
            return;
        }

        const repository = this.repository ??= await this.openRepository();
        const committed = new Map<string, CommittedSession>();
        for (const revision of await repository.recover(this.sourceDirectory))
        {
            if (!revision.current)
            {
                continue;
            }

            const { file } = revision;
            const identity = new MonitoringSessionIdentity(this.sourceDirectory, {
                projectDirectory: file.projectDirectory, sessionId: file.sessionId, agentId: file.agentId, filePath: file.path
            });
            const previous = this.committed.get(identity.key);
            const unchanged = previous?.revisionId === revision.revisionId && previous.version === revision.version;
            committed.set(identity.key, unchanged ? previous : { ...revision, identity });
        }
        this.committed = committed;
        this.recovered = true;
    }

    baseline(identity: MonitoringSessionIdentity): TrackedSessionFile | null
    {
        return this.committed.get(identity.key)?.snapshot ?? null;
    }

    retained(): Iterable<CommittedSession>
    {
        return this.committed.values();
    }

    issues(): MonitoringIssue[]
    {
        return [...this.failedCaptures].map(sessionKey => ({
            kind: MonitoringIssueKind.History, sessionKey, message: 'Cannot save Session History. Capture will retry when the session can be read.'
        }));
    }

    async capture(identity: MonitoringSessionIdentity, file: SessionFile, snapshot: TrackedSessionFile, change: SessionFileChange): Promise<void>
    {
        const previous = this.committed.get(identity.key);
        if (change === SessionFileChange.Unchanged)
        {
            // Keep the committed content aligned with the live generation after recovery.
            if (previous && previous.snapshot !== snapshot)
            {
                this.committed.set(identity.key, { ...previous, snapshot });
            }
            this.failedCaptures.delete(identity.key);
            return;
        }
        if (change === SessionFileChange.Failed)
        {
            return;
        }

        const kind = change === SessionFileChange.Appended ? SessionHistoryCapture.Append : SessionHistoryCapture.NewRevision;
        try
        {
            const version = await this.repository!.capture(this.sourceDirectory, file, snapshot, kind, previous ?? null);
            this.committed.set(identity.key, { ...version, identity, file, snapshot });
            this.failedCaptures.delete(identity.key);
        }
        catch
        {
            // Reload after failure so another connection's commit can become the next baseline.
            this.recovered = false;
            this.failedCaptures.add(identity.key);
        }
    }
}
