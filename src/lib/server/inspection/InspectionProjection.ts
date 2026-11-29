import type {
    InspectionActivityViewModel, InspectionConversationViewModel, InspectionDiagnosticViewModel, InspectionSourceLocation, InspectionSourceReference, InspectionViewModel
} from '../../inspection/InspectionViewModel';
import { SessionDiscoveryStatus } from '../../sessions/SessionDiscoveryViewModel';
import type { ConversationFileResult } from '../conversations/ConversationLoadResult';
import type { ConversationMessage } from '../conversations/ConversationMessage';
import type { ConversationSource } from '../conversations/ConversationSource';
import { ConversationSubstepKind, type ConversationSubstep } from '../conversations/ConversationSubstep';
import { monitoringBrowserKey } from '../monitoring/MonitoringBrowserKey';
import { InspectionSourceResolver } from './InspectionSourceResolver';
import { InspectionUsageProjection } from './InspectionUsageProjection';
import { MonitoringIssueKind, type MonitoringSessionState, type MonitoringSnapshot } from '../monitoring/MonitoringSnapshot';

/** Builds one family's browser view from a single published monitoring snapshot. */
export class InspectionProjection
{
    project(snapshot: MonitoringSnapshot, selectedSessionKey: string): InspectionViewModel | null
    {
        const selected = snapshot.sessions.find(session => monitoringBrowserKey(session.identity.key) === selectedSessionKey);
        if (selected === undefined)
        {
            return null;
        }

        const family = snapshot.families.find(candidate => candidate.memberKeys.includes(selected.identity.key));
        if (family === undefined)
        {
            return null;
        }

        const memberKeys = new Set(family.memberKeys);
        const members = snapshot.sessions.filter(session => memberKeys.has(session.identity.key));
        const retainedFamily = new Map(family.estimation?.source.conversations.map(entry => [entry.file.path, entry]));
        const root = members.find(member => member.identity.key === family.root.key);
        const rootRecords = root?.conversation?.parsed?.conversation.records;
        const currentRoot = rootRecords !== undefined && rootRecords === retainedFamily.get(family.root.conversation.filePath)?.parsed?.conversation.records;
        const linked = new Map<string, ConversationFileResult>();
        const invocations = new Map<string, string>();
        const children = new Map<string, string[]>();

        // Use links only when both retained parses match the currently published files.
        for (const member of members)
        {
            const retained = retainedFamily.get(member.file.path);
            if (!currentRoot || !retained?.parsed || retained.parsed.conversation.records !== member.conversation?.parsed?.conversation.records)
            {
                continue;
            }
            linked.set(member.identity.key, retained);
            const invocation = retained.parsed.conversation.parent?.toolInvocation;
            if (invocation && member.parentKey === family.root.key)
            {
                const activityId = this.activityId(this.source(monitoringBrowserKey(family.root.key), invocation));
                const childKey = monitoringBrowserKey(member.identity.key);
                invocations.set(childKey, activityId);
                const keys = children.get(activityId) ?? [];
                keys.push(childKey);
                children.set(activityId, keys);
            }
        }

        const browserKeys = new Map(members.map(member => [member.file.path, monitoringBrowserKey(member.identity.key)]));
        const diagnostics: InspectionDiagnosticViewModel[] = members.flatMap(member =>
        {
            const retained = linked.get(member.identity.key) ?? member.conversation;
            return (retained?.parsed?.diagnostics ?? []).map(diagnostic => ({
                code: diagnostic.code, message: diagnostic.message,
                locations: diagnostic.sources.flatMap(source =>
                {
                    const key = browserKeys.get(source.conversation.filePath);
                    return key === undefined ? [] : [this.source(key, source)];
                })
            }));
        });

        return {
            selectedSessionKey, rootSessionKey: monitoringBrowserKey(family.root.key), generation: snapshot.generation, status: snapshot.status,
            stale: snapshot.status === SessionDiscoveryStatus.Failed || family.freshness.stale,
            usage: new InspectionUsageProjection().project(snapshot, selected),
            lastSuccessfulAt: family.freshness.lastSuccessfulAt?.toISOString() ?? null,
            diagnostics: [...new Set([...snapshot.freshness.issues, ...family.freshness.issues])]
                .filter(issue => issue.sessionKey === null || memberKeys.has(issue.sessionKey))
                .map(issue => ({
                    code: issue.kind, message: issue.kind === MonitoringIssueKind.Discovery ? 'Session discovery was incomplete.' : issue.message,
                    locations: []
                })),
            conversations: members.map(member =>
            {
                const key = monitoringBrowserKey(member.identity.key);
                return this.conversation(member, invocations.get(key) ?? null, children, diagnostics.filter(diagnostic =>
                    diagnostic.locations.some(location => location.sessionKey === key)
                ));
            })
        };
    }

    private conversation(
        member: MonitoringSessionState,
        invocationActivityId: string | null,
        children: ReadonlyMap<string, readonly string[]>,
        diagnostics: InspectionDiagnosticViewModel[]
    ): InspectionConversationViewModel
    {
        const key = monitoringBrowserKey(member.identity.key);
        const conversation = member.conversation?.parsed?.conversation;
        const revision = InspectionSourceResolver.revision(member);
        for (const warning of member.conversation?.warnings ?? [])
        {
            diagnostics.push({
                code: warning.code, message: warning.message,
                locations: warning.lineNumber === undefined ? [] : [{ sessionKey: key, lineNumber: warning.lineNumber, blockIndex: null }]
            });
        }

        // Whole-record diagnostics apply to all its blocks, while block diagnostics keep their precise location.
        const byLocation = new Map<string, Set<InspectionDiagnosticViewModel>>();
        for (const diagnostic of diagnostics)
        {
            for (const location of diagnostic.locations)
            {
                const id = this.activityId(location);
                const entries = byLocation.get(id) ?? new Set();
                entries.add(diagnostic);
                byLocation.set(id, entries);
            }
        }
        const messages = new Map(conversation?.messages.map(message => [message.source.lineNumber, message]));
        const activity = (step: ConversationSubstep): InspectionActivityViewModel =>
        {
            const source = { ...this.source(key, step.source), revision };
            const id = this.activityId(source);
            const recordId = this.activityId({ ...source, blockIndex: null });
            const message = step.messageSource === null ? undefined : messages.get(step.messageSource.lineNumber);
            return this.activity(step, source, id, message, children.get(id) ?? [], [...new Set([
                ...(byLocation.get(recordId) ?? []), ...(byLocation.get(id) ?? [])
            ])]);
        };

        return {
            sessionKey: key, sessionId: member.file.sessionId, agentId: member.file.agentId,
            parentKey: member.parentKey === null ? null : monitoringBrowserKey(member.parentKey), invocationActivityId,
            orphan: member.orphan, available: conversation !== undefined, stale: member.freshness.stale,
            deferredTrailingRecord: member.conversation?.deferredTrailingRecord ?? false, sourceUpdatedAt: member.sourceUpdatedAt?.toISOString() ?? null,
            leadingActivities: conversation?.unattachedActivity.map(activity) ?? [],
            turns: conversation?.turns.map(turn =>
            {
                const initiatingMessage = { ...this.source(key, turn.initiatingMessage), revision };
                const id = this.activityId(initiatingMessage);
                return {
                    id: `turn.${id}`, initiatingMessage, status: turn.status,
                    activities: turn.substeps.map(activity), diagnostics: [...(byLocation.get(id) ?? [])]
                };
            }) ?? [],
            diagnostics
        };
    }

    private activity(
        step: ConversationSubstep,
        source: InspectionSourceReference,
        id: string,
        message: ConversationMessage | undefined,
        subagentKeys: readonly string[],
        diagnostics: readonly InspectionDiagnosticViewModel[]
    ): InspectionActivityViewModel
    {
        const content = this.object(step.content);
        let label: string | null = null;
        let text: string[] = [];
        switch (step.kind)
        {
            case ConversationSubstepKind.Text:
                text = this.text(typeof step.content === 'string' ? step.content : content?.text);
                break;
            case ConversationSubstepKind.Thinking:
                text = this.text(content?.thinking);
                break;
            case ConversationSubstepKind.ToolCall:
                label = this.string(content?.name);
                break;
            case ConversationSubstepKind.ToolResult:
                label = content?.is_error === true ? 'Error' : null;
                text = Array.isArray(content?.content)
                    ? content.content.flatMap(block =>
                    {
                        const part = this.object(block);
                        return part?.type === 'text' ? this.text(part.text) : [];
                    })
                    : this.text(content?.content);
                break;
            case ConversationSubstepKind.SystemEvent:
                label = this.string(content?.subtype);
                text = this.text(content?.content);
                break;
            case ConversationSubstepKind.Unknown:
                label = this.string(content?.type);
                break;
        }
        return {
            id, source, messageId: message === undefined ? null : this.activityId(this.source(source.sessionKey, message.source)),
            role: message?.role ?? null, userOrigin: message?.userOrigin ?? null, model: message?.model ?? null,
            kind: step.kind, status: step.status, timestamp: step.timestamp, chronologyUncertain: step.chronologyUncertain,
            label, text, subagentKeys, diagnostics
        };
    }

    private source(sessionKey: string, source: ConversationSource): InspectionSourceLocation
    {
        return { sessionKey, lineNumber: source.lineNumber, blockIndex: source.blockIndex };
    }

    private activityId(source: InspectionSourceLocation): string
    {
        return `${source.sessionKey}.${source.lineNumber}.${source.blockIndex ?? 'record'}`;
    }

    private object(value: unknown): Record<string, unknown> | null
    {
        return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null;
    }

    private string(value: unknown): string | null
    {
        return typeof value === 'string' ? value : null;
    }

    private text(value: unknown): string[]
    {
        return typeof value === 'string' ? [value] : [];
    }
}
