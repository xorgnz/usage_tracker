import type { InspectionSourceReference } from '../inspection/InspectionViewModel';
import type { SessionDiscoveryStatus } from '../sessions/SessionDiscoveryViewModel';

export enum SearchActivityKind
{
    UserMessage = 'user-message',
    AssistantMessage = 'assistant-message',
    Thinking = 'thinking',
    ToolCall = 'tool-call',
    ToolResult = 'tool-result',
    SystemEvent = 'system-event',
    Unknown = 'unknown'
}

export interface SessionSearchCriteria
{
    readonly query: string;
    readonly project?: string;
    readonly fromDate?: string;
    readonly throughDate?: string;
    readonly kind?: SearchActivityKind;
    readonly model?: string;
}

export interface SearchInspectionReference extends InspectionSourceReference
{
    readonly activityId: string;
}

export interface SessionSearchHitViewModel
{
    readonly kind: SearchActivityKind;
    readonly timestamp: string | null;
    readonly model: string | null;
    readonly snippet: string | null;
    readonly inspection: SearchInspectionReference | null;
    readonly href: string | null;
}

export interface SessionSearchGroupViewModel
{
    readonly sessionKey: string;
    readonly parentKey: string | null;
    readonly sessionId: string;
    readonly agentId: string | null;
    readonly project: string;
    readonly hits: readonly SessionSearchHitViewModel[];
}

export interface SessionSearchViewModel
{
    readonly generation: number;
    readonly status: SessionDiscoveryStatus;
    readonly groups: readonly SessionSearchGroupViewModel[];
}
