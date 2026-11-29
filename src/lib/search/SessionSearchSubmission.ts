import type { SessionSearchCriteria, SessionSearchViewModel } from './SessionSearchViewModel';

export interface SessionSearchState
{
    readonly result: SessionSearchViewModel | null;
    readonly pending: boolean;
    readonly issue: string | null;
}

type SearchTransport = (criteria: SessionSearchCriteria, signal: AbortSignal) => Promise<SessionSearchViewModel>;

/** Owns the lifetime of explicit submissions independently of monitoring and form edits. */
export class SessionSearchSubmission
{
    private readonly transport: SearchTransport;
    private readonly publish: (state: SessionSearchState) => void;
    private request: AbortController | null = null;
    private result: SessionSearchViewModel | null = null;

    constructor(transport: SearchTransport, publish: (state: SessionSearchState) => void)
    {
        this.transport = transport;
        this.publish = publish;
    }

    async submit(criteria: SessionSearchCriteria): Promise<void>
    {
        this.request?.abort();
        const request = new AbortController();
        this.request = request;
        this.publish({ result: this.result, pending: true, issue: null });

        try
        {
            const result = await this.transport(criteria, request.signal);
            if (this.request !== request) return;
            this.result = result;
            this.publish({ result, pending: false, issue: null });
        }
        catch (failure)
        {
            if (this.request !== request) return;
            const issue = failure instanceof Error ? failure.message : 'Search failed. Try again.';
            this.publish({ result: this.result, pending: false, issue });
        }
        finally
        {
            if (this.request === request) this.request = null;
        }
    }

    dispose(): void
    {
        this.request?.abort();
        this.request = null;
    }
}
