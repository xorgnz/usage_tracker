import { mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setImmediate } from 'node:timers/promises';
import type { SessionWarning } from '../../sessions/SessionDiscoveryViewModel';
import type { TrackedSessionFile } from '../sessions/IncrementalSessionRead';
import type { SessionFileFields } from '../sessions/SessionFile';
import type { SessionRecord } from '../sessions/SessionReadResult';
import { SessionHistoryCapture, SessionHistoryProgress, type RetainedSessionRevision, type SessionHistoryVersion } from './SessionHistoryRevision';

interface HistoryRevisionRow
{
    id: number;
    version: number;
    file: string;
    progress: string;
    record_count: number;
    warning_count: number;
}

/** Owns the history schema and publishes only committed, source-scoped revisions. */
export class SessionHistoryDAO
{
    private static readonly batchSize = 128;
    private readonly database: DatabaseSync;
    private pending: Promise<void> = Promise.resolve();

    private constructor(database: DatabaseSync)
    {
        this.database = database;
    }

    static async open(databasePath: string): Promise<SessionHistoryDAO>
    {
        const path = resolve(databasePath);
        await mkdir(dirname(path), { recursive: true, mode: 0o700 });
        const database = new DatabaseSync(path);
        const repository = new SessionHistoryDAO(database);

        try
        {
            await repository.transaction('BEGIN IMMEDIATE', () =>
            {
                const version = database.prepare('PRAGMA user_version').get()?.user_version;
                if (version === 0)
                {
                    database.exec(`
                        CREATE TABLE revision (
                            id INTEGER PRIMARY KEY,
                            source TEXT NOT NULL,
                            session_key TEXT NOT NULL,
                            version INTEGER NOT NULL,
                            file TEXT NOT NULL,
                            progress TEXT NOT NULL,
                            record_count INTEGER NOT NULL,
                            warning_count INTEGER NOT NULL
                        ) STRICT;
                        CREATE INDEX revision_session ON revision(source, session_key, id);
                        CREATE INDEX revision_source ON revision(source, id);
                        CREATE TABLE record (
                            revision_id INTEGER NOT NULL REFERENCES revision(id),
                            line_number INTEGER NOT NULL CHECK (line_number > 0),
                            source_json TEXT NOT NULL,
                            PRIMARY KEY (revision_id, line_number)
                        ) STRICT, WITHOUT ROWID;
                        CREATE TABLE warning (
                            revision_id INTEGER NOT NULL REFERENCES revision(id),
                            ordinal INTEGER NOT NULL,
                            diagnostic TEXT NOT NULL,
                            PRIMARY KEY (revision_id, ordinal)
                        ) STRICT, WITHOUT ROWID;
                        PRAGMA user_version = 1;
                    `);
                }
                else if (version !== 1)
                {
                    throw new Error(`Unsupported Session History schema version: ${version}.`);
                }
            });
            return repository;
        }
        catch (error)
        {
            database.close();
            throw error;
        }
    }

    /**
     * Capture a successful reader snapshot. Append requires a verified prefix and writes only its suffix.
     * The expected version protects the session head across retries and concurrent captures.
     */
    capture(
        source: string,
        file: SessionFileFields,
        snapshot: TrackedSessionFile,
        kind: SessionHistoryCapture,
        expected: SessionHistoryVersion | null
    ): Promise<SessionHistoryVersion>
    {
        return this.enqueue(() => this.transaction('BEGIN IMMEDIATE', async () =>
        {
            if (!source.trim() || file.path !== snapshot.filePath)
            {
                throw new Error('Session History capture requires a configured source and matching file path.');
            }

            const key = JSON.stringify([file.projectDirectory, file.sessionId, file.agentId, file.path]);
            const head = this.database.prepare(`
                SELECT id, version, progress, record_count, warning_count
                FROM revision WHERE source = ? AND session_key = ? ORDER BY id DESC LIMIT 1
            `).get(source, key) as Pick<HistoryRevisionRow, 'id' | 'version' | 'progress' | 'record_count' | 'warning_count'> | undefined;
            if ((head?.id ?? null) !== (expected?.revisionId ?? null) || (head?.version ?? null) !== (expected?.version ?? null))
            {
                throw new Error('Session History changed after the expected revision was read.');
            }

            const metadata = JSON.stringify({
                sessionId: file.sessionId,
                agentId: file.agentId,
                parentSessionId: file.parentSessionId,
                projectDirectory: file.projectDirectory,
                filename: file.filename,
                path: file.path,
                sizeBytes: file.sizeBytes,
                createdAt: file.createdAt.toISOString(),
                modifiedAt: file.modifiedAt.toISOString()
            });
            const progress = SessionHistoryProgress.encode(snapshot);
            const recordCount = snapshot.records.length;
            const warningCount = snapshot.warnings.length;
            let revisionId: number;
            let version: number;
            let firstRecord = 0;
            let firstWarning = 0;
            let firstLine = 1;

            if (kind === SessionHistoryCapture.Append)
            {
                if (!head)
                {
                    throw new Error('Cannot append without a committed Session History revision.');
                }

                const previous = SessionHistoryProgress.decode(head.progress);
                if (snapshot.generation <= previous.generation || snapshot.revision.deviceId !== previous.revision.deviceId
                    || snapshot.revision.fileId !== previous.revision.fileId || snapshot.readOffsetBytes < previous.readOffsetBytes
                    || snapshot.completeOffsetBytes < previous.completeOffsetBytes || snapshot.nextLineNumber < previous.nextLineNumber
                    || recordCount < head.record_count || warningCount < head.warning_count)
                {
                    throw new Error('Session History append does not extend the committed revision.');
                }

                revisionId = head.id;
                version = head.version + 1;
                firstRecord = head.record_count;
                firstWarning = head.warning_count;
                firstLine = previous.nextLineNumber;
                this.database.prepare(`
                    UPDATE revision SET version = ?, file = ?, progress = ?, record_count = ?, warning_count = ? WHERE id = ?
                `).run(version, metadata, progress, recordCount, warningCount, revisionId);
            }
            else
            {
                version = 1;
                const inserted = this.database.prepare(`
                    INSERT INTO revision(source, session_key, version, file, progress, record_count, warning_count)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                `).run(source, key, version, metadata, progress, recordCount, warningCount);
                revisionId = Number(inserted.lastInsertRowid);
            }

            // Yield between batches while the transaction keeps partial writes invisible.
            const insertRecord = this.database.prepare('INSERT INTO record VALUES (?, ?, ?)');
            for (let index = firstRecord; index < recordCount; index++)
            {
                const { lineNumber, sourceJson } = snapshot.records[index];
                if (sourceJson === undefined || lineNumber < firstLine || lineNumber >= snapshot.nextLineNumber)
                {
                    throw new Error(`Missing original JSON or invalid source line: ${lineNumber}.`);
                }
                insertRecord.run(revisionId, lineNumber, sourceJson);
                if ((index - firstRecord + 1) % SessionHistoryDAO.batchSize === 0)
                {
                    await setImmediate();
                }
            }

            const insertWarning = this.database.prepare('INSERT INTO warning VALUES (?, ?, ?)');
            for (let index = firstWarning; index < warningCount; index++)
            {
                insertWarning.run(revisionId, index, JSON.stringify(snapshot.warnings[index]));
                if ((index - firstWarning + 1) % SessionHistoryDAO.batchSize === 0)
                {
                    await setImmediate();
                }
            }
            return { revisionId, version };
        }));
    }

    /** Recover current and superseded revisions from one consistent read of the configured source. */
    recover(source: string): Promise<RetainedSessionRevision[]>
    {
        return this.enqueue(() => this.transaction('BEGIN', async () =>
        {
            const revisions: RetainedSessionRevision[] = [];
            const selectRevisions = this.database.prepare(`
                SELECT r.id, r.version, r.file, r.progress, r.id = (
                    SELECT latest.id FROM revision latest
                    WHERE latest.source = r.source AND latest.session_key = r.session_key ORDER BY latest.id DESC LIMIT 1
                ) AS current
                FROM revision r WHERE r.source = ? ORDER BY r.id
            `);
            const selectRecords = this.database.prepare('SELECT line_number, source_json FROM record WHERE revision_id = ? ORDER BY line_number');
            const selectWarnings = this.database.prepare('SELECT diagnostic FROM warning WHERE revision_id = ? ORDER BY ordinal');
            let processed = 0;

            for (const row of selectRevisions.iterate(source) as Iterable<Pick<HistoryRevisionRow, 'id' | 'version' | 'file' | 'progress'> & { current: number }>)
            {
                const file = JSON.parse(row.file) as Omit<SessionFileFields, 'createdAt' | 'modifiedAt'> & { createdAt: string; modifiedAt: string };
                const records: SessionRecord[] = [];
                const warnings: SessionWarning[] = [];

                for (const record of selectRecords.iterate(row.id) as Iterable<{ line_number: number; source_json: string }>)
                {
                    records.push({ lineNumber: record.line_number, sourceJson: record.source_json, value: JSON.parse(record.source_json) });
                    if (++processed % SessionHistoryDAO.batchSize === 0)
                    {
                        await setImmediate();
                    }
                }
                for (const warning of selectWarnings.iterate(row.id))
                {
                    warnings.push(JSON.parse(warning.diagnostic as string) as SessionWarning);
                    if (++processed % SessionHistoryDAO.batchSize === 0)
                    {
                        await setImmediate();
                    }
                }
                revisions.push({
                    revisionId: row.id,
                    version: row.version,
                    current: row.current === 1,
                    file: { ...file, createdAt: new Date(file.createdAt), modifiedAt: new Date(file.modifiedAt) },
                    snapshot: { ...SessionHistoryProgress.decode(row.progress), records, warnings }
                });
                if (++processed % SessionHistoryDAO.batchSize === 0)
                {
                    await setImmediate();
                }
            }
            return revisions;
        }));
    }

    close(): Promise<void>
    {
        return this.enqueue(() => this.database.close());
    }

    // Serialize connection use because a transaction can yield between batches.
    private enqueue<T>(work: () => T | Promise<T>): Promise<T>
    {
        const result = this.pending.then(work);
        this.pending = result.then(() => undefined, () => undefined);
        return result;
    }

    private async transaction<T>(begin: 'BEGIN' | 'BEGIN IMMEDIATE', work: () => T | Promise<T>): Promise<T>
    {
        this.database.exec(begin);
        try
        {
            const result = await work();
            this.database.exec('COMMIT');
            return result;
        }
        catch (error)
        {
            try
            {
                this.database.exec('ROLLBACK');
            }
            catch (rollbackError)
            {
                throw new AggregateError([error, rollbackError], 'Session History transaction and rollback failed.');
            }
            throw error;
        }
    }
}
