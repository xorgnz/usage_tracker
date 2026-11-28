import { createHash, randomUUID } from 'node:crypto';
import type { InspectionSourceReference } from '../../inspection/InspectionViewModel';
import type { ConversationSubstep } from '../conversations/ConversationSubstep';
import { monitoringBrowserKey } from '../monitoring/MonitoringBrowserKey';
import type { MonitoringSessionState, MonitoringSnapshot } from '../monitoring/MonitoringSnapshot';

export class InspectionSourceResolver
{
    private static readonly publicationId = randomUUID();

    static revision(session: MonitoringSessionState): string | null
    {
        const tracked = session.tracked;
        if (tracked === null || session.parsedFileGeneration !== tracked.generation || !session.conversation?.parsed)
        {
            return null;
        }

        // Bind references to the exact parsed file publication, including after a coordinator restart.
        const revision = tracked.revision;
        return createHash('sha256').update(JSON.stringify([
            this.publicationId, session.identity.key, tracked.generation, revision.deviceId, revision.fileId, revision.sizeBytes,
            revision.modifiedAtNs.toString(), revision.changedAtNs.toString()
        ])).digest('base64url');
    }

    resolve(snapshot: MonitoringSnapshot, selected: MonitoringSessionState, reference: InspectionSourceReference): InspectionSourceResult
    {
        const family = snapshot.families.find(candidate => candidate.memberKeys.includes(selected.identity.key));
        const owner = snapshot.sessions.find(session => monitoringBrowserKey(session.identity.key) === reference.sessionKey);
        if (owner === undefined || !family?.memberKeys.includes(owner.identity.key))
        {
            return { status: 'missing' };
        }

        if (reference.revision === null || reference.revision !== InspectionSourceResolver.revision(owner))
        {
            return { status: 'unavailable' };
        }

        // A content block references its full containing record. Match its location inside that record.
        const record = owner.tracked?.records.find(candidate => candidate.lineNumber === reference.lineNumber);
        if (record === undefined)
        {
            return { status: 'missing' };
        }
        if (reference.blockIndex !== null)
        {
            const steps = owner.conversation?.parsed?.conversation;
            const matches = (step: ConversationSubstep) =>
                step.source.lineNumber === reference.lineNumber && step.source.blockIndex === reference.blockIndex;
            if (!steps?.unattachedActivity.some(matches) && !steps?.turns.some(turn => turn.substeps.some(matches)))
            {
                return { status: 'missing' };
            }
        }

        return { status: 'found', json: record.sourceJson ?? JSON.stringify(record.value) };
    }
}

type InspectionSourceResult = { readonly status: 'found'; readonly json: string } | { readonly status: 'missing' | 'unavailable' };
