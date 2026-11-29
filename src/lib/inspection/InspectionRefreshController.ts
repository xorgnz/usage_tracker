import type { InspectionViewModel } from './InspectionViewModel';

interface InspectionRefreshState
{
    readonly snapshot: InspectionViewModel;
    readonly failed: boolean;
}

type InspectionFetch = (key: string, signal: AbortSignal) => Promise<InspectionViewModel>;

/** Owns refresh scheduling and request lifetime for one selected conversation. */
export class InspectionRefreshController
{
    private static readonly intervalMs = 5000;
    private readonly page: Document;
    private readonly fetchSnapshot: InspectionFetch;
    private readonly publish: (state: InspectionRefreshState) => void;
    private snapshot: InspectionViewModel;
    private timer: ReturnType<typeof setTimeout> | undefined;
    private request: AbortController | null = null;
    private disposed = false;

    constructor(page: Document, initial: InspectionViewModel, fetchSnapshot: InspectionFetch, publish: (state: InspectionRefreshState) => void)
    {
        this.page = page;
        this.snapshot = initial;
        this.fetchSnapshot = fetchSnapshot;
        this.publish = publish;
        this.page.addEventListener('visibilitychange', this.visibilityChanged);
        this.schedule();
    }

    async refresh(): Promise<void>
    {
        if (this.disposed || this.page.hidden || this.request !== null) return;

        clearTimeout(this.timer);
        const request = new AbortController();
        this.request = request;
        const key = this.snapshot.selectedSessionKey;
        try
        {
            const next = await this.fetchSnapshot(key, request.signal);
            if (this.request !== request) return;

            // A stale publication can describe a failed server refresh with retained or partial data.
            if (next.selectedSessionKey !== key || next.stale)
            {
                this.publish({ snapshot: this.snapshot, failed: true });
                return;
            }
            this.snapshot = next;
            this.publish({ snapshot: next, failed: false });
        }
        catch
        {
            if (this.request === request) this.publish({ snapshot: this.snapshot, failed: true });
        }
        finally
        {
            if (this.request === request)
            {
                this.request = null;
                this.schedule();
            }
        }
    }

    dispose(): void
    {
        this.disposed = true;
        this.page.removeEventListener('visibilitychange', this.visibilityChanged);
        this.cancel();
    }

    private readonly visibilityChanged = (): void =>
    {
        if (this.page.hidden) this.cancel();
        else void this.refresh();
    };

    private cancel(): void
    {
        clearTimeout(this.timer);
        this.request?.abort();
        this.request = null;
    }

    private schedule(): void
    {
        if (this.page.hidden || this.disposed) return;
        this.timer = setTimeout(() => void this.refresh(), InspectionRefreshController.intervalMs);
    }
}
