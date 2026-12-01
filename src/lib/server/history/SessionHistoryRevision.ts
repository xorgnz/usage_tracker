import type { SessionFileFields } from '../sessions/SessionFile';
import type { SessionFileCheckpoint, SessionFileRevision, TrackedSessionFile } from '../sessions/IncrementalSessionRead';

export interface SessionHistoryVersion
{
    readonly revisionId: number;
    readonly version: number;
}

export interface RetainedSessionRevision extends SessionHistoryVersion
{
    readonly file: SessionFileFields;
    readonly snapshot: TrackedSessionFile;
    readonly current: boolean;
}

export enum SessionHistoryCapture
{
    NewRevision,
    Append
}

interface SessionReadProgress
{
    readonly filePath: string;
    readonly generation: number;
    readonly readOffsetBytes: number;
    readonly completeOffsetBytes: number;
    readonly nextLineNumber: number;
    readonly revision: SessionFileRevision;
    readonly lastSuccessfulReadAt: Date;
    readonly trailingBytes: Uint8Array;
    readonly checkpoints: readonly SessionFileCheckpoint[];
}

interface StoredFileRevision
{
    deviceId: string;
    fileId: string;
    sizeBytes: number;
    modifiedAt: string;
    changedAt: string;
    modifiedAtNs: string;
    changedAtNs: string;
}

interface StoredFileCheckpoint
{
    offsetBytes: number;
    bytes: string;
}

// Keep the on-disk shape independent of Node's in-memory Date, bigint and byte representations.
interface StoredSessionProgress
{
    filePath: string;
    generation: number;
    readOffsetBytes: number;
    completeOffsetBytes: number;
    nextLineNumber: number;
    revision: StoredFileRevision;
    lastSuccessfulReadAt: string;
    trailingBytes: string;
    checkpoints: StoredFileCheckpoint[];
}

export class SessionHistoryProgress
{
    static encode(snapshot: TrackedSessionFile): string
    {
        const { revision, checkpoints } = snapshot;
        const stored: StoredSessionProgress = {
            filePath: snapshot.filePath,
            generation: snapshot.generation,
            readOffsetBytes: snapshot.readOffsetBytes,
            completeOffsetBytes: snapshot.completeOffsetBytes,
            nextLineNumber: snapshot.nextLineNumber,
            revision: {
                ...revision,
                modifiedAt: revision.modifiedAt.toISOString(),
                changedAt: revision.changedAt.toISOString(),
                modifiedAtNs: revision.modifiedAtNs.toString(),
                changedAtNs: revision.changedAtNs.toString()
            },
            lastSuccessfulReadAt: snapshot.lastSuccessfulReadAt.toISOString(),
            trailingBytes: Buffer.from(snapshot.trailingBytes).toString('base64'),
            checkpoints: checkpoints.map(({ offsetBytes, bytes }) => ({ offsetBytes, bytes: Buffer.from(bytes).toString('base64') }))
        };
        return JSON.stringify(stored);
    }

    static decode(json: string): SessionReadProgress
    {
        const stored = JSON.parse(json) as StoredSessionProgress;
        return {
            ...stored,
            revision: {
                ...stored.revision,
                modifiedAt: new Date(stored.revision.modifiedAt),
                changedAt: new Date(stored.revision.changedAt),
                modifiedAtNs: BigInt(stored.revision.modifiedAtNs),
                changedAtNs: BigInt(stored.revision.changedAtNs)
            },
            lastSuccessfulReadAt: new Date(stored.lastSuccessfulReadAt),
            trailingBytes: Buffer.from(stored.trailingBytes, 'base64'),
            checkpoints: stored.checkpoints.map(({ offsetBytes, bytes }) => ({ offsetBytes, bytes: Buffer.from(bytes, 'base64') }))
        };
    }
}
