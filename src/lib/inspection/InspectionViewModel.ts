import type { MonitoringCalculationViewModel, MonitoringUsageViewModel } from '../monitoring/MonitoringViewModel';
import type { SessionDiscoveryStatus } from '../sessions/SessionDiscoveryViewModel';

export interface InspectionSourceLocation
{
    readonly sessionKey: string;
    readonly lineNumber: number;
    readonly blockIndex: number | null;
}

export interface InspectionSourceReference extends InspectionSourceLocation
{
    readonly revision: string | null;
}

export interface InspectionDiagnosticViewModel
{
    readonly code: string;
    readonly message: string;
    readonly locations: readonly InspectionSourceLocation[];
}

export interface InspectionActivityViewModel
{
    readonly id: string;
    readonly source: InspectionSourceReference;
    readonly messageId: string | null;
    readonly role: 'user' | 'assistant' | null;
    readonly userOrigin: 'initiating' | 'tool-result' | 'synthetic' | 'unknown' | null;
    readonly model: string | null;
    readonly kind: 'text' | 'thinking' | 'tool-call' | 'tool-result' | 'system-event' | 'unknown';
    readonly status: InspectionActivityStatus;
    readonly timestamp: string | null;
    readonly chronologyUncertain: boolean;
    readonly label: string | null;
    readonly text: readonly string[];
    readonly subagentKeys: readonly string[];
    readonly diagnostics: readonly InspectionDiagnosticViewModel[];
}

export type InspectionActivityStatus = 'complete' | 'incomplete' | 'interrupted' | 'unknown';

export interface InspectionTurnViewModel
{
    readonly id: string;
    readonly initiatingMessage: InspectionSourceReference;
    readonly status: InspectionActivityStatus;
    readonly activities: readonly InspectionActivityViewModel[];
    readonly diagnostics: readonly InspectionDiagnosticViewModel[];
}

export interface InspectionConversationViewModel
{
    readonly sessionKey: string;
    readonly sessionId: string;
    readonly agentId: string | null;
    readonly parentKey: string | null;
    readonly invocationActivityId: string | null;
    readonly orphan: boolean;
    readonly available: boolean;
    readonly stale: boolean;
    readonly deferredTrailingRecord: boolean;
    readonly sourceUpdatedAt: string | null;
    readonly leadingActivities: readonly InspectionActivityViewModel[];
    readonly turns: readonly InspectionTurnViewModel[];
    readonly diagnostics: readonly InspectionDiagnosticViewModel[];
}

export interface InspectionResponseUsageViewModel
{
    readonly line: number;
    readonly observationLines: readonly number[];
    readonly usage: MonitoringUsageViewModel;
}

export interface InspectionUsageViewModel
{
    readonly own: MonitoringUsageViewModel | null;
    readonly combined: MonitoringUsageViewModel | null;
    readonly turns: Readonly<Partial<Record<number, MonitoringUsageViewModel>>>;
    readonly responses: readonly InspectionResponseUsageViewModel[];
    readonly substeps: Readonly<Partial<Record<string, MonitoringUsageViewModel>>>;
    readonly sharedResponses: Readonly<Partial<Record<string, number>>>;
    readonly calculations: readonly MonitoringCalculationViewModel[];
}

export interface InspectionViewModel
{
    readonly selectedSessionKey: string;
    readonly usage: InspectionUsageViewModel | null;
    readonly rootSessionKey: string;
    readonly generation: number;
    readonly status: SessionDiscoveryStatus;
    readonly stale: boolean;
    readonly lastSuccessfulAt: string | null;
    readonly diagnostics: readonly InspectionDiagnosticViewModel[];
    readonly conversations: readonly InspectionConversationViewModel[];
}
