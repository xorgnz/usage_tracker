import { SearchActivityKind, type SearchInspectionReference } from '../../search/SessionSearchViewModel';
import { inspectionActivityId } from '../../inspection/InspectionActivityId';
import { ConversationMessageRole, type ConversationMessage } from '../conversations/ConversationMessage';
import { ConversationSubstepKind, type ConversationSubstep } from '../conversations/ConversationSubstep';
import { InspectionSourceResolver } from '../inspection/InspectionSourceResolver';
import { monitoringBrowserKey } from '../monitoring/MonitoringBrowserKey';
import { MonitoringProjectLabels } from '../monitoring/MonitoringProjectLabels';
import type { MonitoringSnapshot } from '../monitoring/MonitoringSnapshot';
import type { SearchableActivity, SearchableSession } from './SearchableActivity';

const kinds: Record<ConversationSubstepKind, SearchActivityKind> = {
    [ConversationSubstepKind.Text]: SearchActivityKind.Unknown,
    [ConversationSubstepKind.Thinking]: SearchActivityKind.Thinking,
    [ConversationSubstepKind.ToolCall]: SearchActivityKind.ToolCall,
    [ConversationSubstepKind.ToolResult]: SearchActivityKind.ToolResult,
    [ConversationSubstepKind.SystemEvent]: SearchActivityKind.SystemEvent,
    [ConversationSubstepKind.Unknown]: SearchActivityKind.Unknown
};

/** Projects the snapshot's retained parse without reading or interpreting files again. */
export class SearchActivityProjection
{
    *activities(snapshot: MonitoringSnapshot): IterableIterator<SearchableActivity>
    {
        const sessions = new Map(snapshot.sessions.map(member => [member.identity.key, member]));
        const projects = new MonitoringProjectLabels(sessions);
        for (const member of snapshot.sessions)
        {
            const conversation = member.conversation?.parsed?.conversation;
            if (conversation === undefined) continue;

            const session: SearchableSession = {
                key: monitoringBrowserKey(member.identity.key),
                parentKey: member.parentKey === null ? null : monitoringBrowserKey(member.parentKey),
                sessionId: member.file.sessionId,
                agentId: member.file.agentId,
                project: projects.label(member)
            };
            const revision = InspectionSourceResolver.revision(member);
            const messages = new Map(conversation.messages.map(message => [message.source.lineNumber, message]));
            // Read exact raw JSON only when it belongs to the same file publication as the parsed activities.
            const raw = new Map(revision === null ? [] : member.tracked?.records.map(record => [record.lineNumber, record.sourceJson]));
            const representedLines = new Set<number>();
            for (const steps of [conversation.unattachedActivity, ...conversation.turns.map(turn => turn.substeps)])
            {
                for (const step of steps)
                {
                    const line = step.source.lineNumber;
                    yield this.activity(session, step, messages.get(line), revision, raw.get(line));
                    representedLines.add(line);
                }
            }
            const turnLines = new Set(conversation.turns.map(turn => turn.initiatingMessage.lineNumber));
            for (const [line, message] of messages)
            {
                if (representedLines.has(line)) continue;

                // An empty initiating message still has a turn anchor in Inspection.
                yield {
                    session, kind: this.messageKind(message), timestamp: message.timestamp, model: message.model, text: [],
                    inspection: turnLines.has(line) ? this.reference(session.key, line, null, revision, 'turn.') : null
                };
            }
        }
    }

    private activity(
        session: SearchableSession, step: ConversationSubstep, message: ConversationMessage | undefined, revision: string | null, raw: string | undefined
    ): SearchableActivity
    {
        const { lineNumber, blockIndex } = step.source;
        const text = this.text(step, raw);
        return {
            session, kind: step.kind === ConversationSubstepKind.Text && message ? this.messageKind(message) : kinds[step.kind],
            timestamp: message === undefined ? this.timestamp(step) : step.timestamp, model: message?.model ?? null, text,
            inspection: this.reference(session.key, lineNumber, blockIndex, revision)
        };
    }

    private timestamp(step: ConversationSubstep): string | null
    {
        const content = step.content;
        if (step.timestamp === null && step.kind === ConversationSubstepKind.Unknown && step.source.blockIndex === null
            && typeof content === 'object' && content !== null && 'timestamp' in content
            && typeof content.timestamp === 'string' && Number.isFinite(Date.parse(content.timestamp)))
        {
            return content.timestamp;
        }
        return step.timestamp;
    }

    private messageKind(message: ConversationMessage): SearchActivityKind
    {
        return message.role === ConversationMessageRole.User ? SearchActivityKind.UserMessage : SearchActivityKind.AssistantMessage;
    }

    private text(step: ConversationSubstep, raw: string | undefined): readonly string[]
    {
        const value = step.content;
        if (step.kind === ConversationSubstepKind.Unknown)
        {
            return [step.source.blockIndex === null && raw !== undefined ? raw : JSON.stringify(value) ?? ''];
        }
        if (typeof value === 'string') return [value];
        if (typeof value !== 'object' || value === null) return [];

        // Keep natural text for snippets and retain structured content under the same activity.
        const plain = Object.entries(value).flatMap(([field, item]) =>
            field !== 'type' && typeof item === 'string' ? [item] : []
        );
        return [...new Set([...plain, JSON.stringify(value)])];
    }

    private reference(sessionKey: string, lineNumber: number, blockIndex: number | null, revision: string | null, prefix = ''): SearchInspectionReference
    {
        const source = { sessionKey, lineNumber, blockIndex, revision };
        return { ...source, activityId: prefix + inspectionActivityId(source) };
    }
}
