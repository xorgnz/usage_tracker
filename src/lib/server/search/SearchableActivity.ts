import type { SearchActivityKind, SearchInspectionReference } from '../../search/SessionSearchViewModel';

export interface SearchableSession
{
    readonly key: string;
    readonly parentKey: string | null;
    readonly sessionId: string;
    readonly agentId: string | null;
    readonly project: string;
}

/** Search text stays on the server. Results can select a snippet from the matching activity. */
export interface SearchableActivity
{
    readonly session: SearchableSession;
    readonly kind: SearchActivityKind;
    readonly timestamp: string | null;
    readonly model: string | null;
    readonly text: readonly string[];
    readonly inspection: SearchInspectionReference | null;
}
