import type {
    SearchInspectionReference, SessionSearchCriteria, SessionSearchGroupViewModel, SessionSearchHitViewModel, SessionSearchViewModel
} from '../../search/SessionSearchViewModel';
import { SessionDiscoveryStatus } from '../../sessions/SessionDiscoveryViewModel';
import type { MonitoringSnapshot, MonitoringUpdater } from '../monitoring/MonitoringSnapshot';
import { SearchActivityProjection } from './SearchActivityProjection';
import type { SearchableActivity } from './SearchableActivity';

type SearchGroup = Omit<SessionSearchGroupViewModel, 'hits'> & { readonly hits: SessionSearchHitViewModel[] };

/** Executes one submitted search against one publication from the configured source. */
export class SessionSearchService
{
    private static readonly snippetLength = 160;
    private static readonly snippetContext = 48;
    private readonly monitoring: MonitoringUpdater;
    private readonly projection = new SearchActivityProjection();

    constructor(monitoring: MonitoringUpdater)
    {
        this.monitoring = monitoring;
    }

    async search(criteria: SessionSearchCriteria): Promise<SessionSearchViewModel>
    {
        const snapshot = await this.monitoring.refresh();
        const groups = new Map<string, SearchGroup>();
        const needle = criteria.query === '' ? null : new RegExp(criteria.query.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&'), 'iu');

        // The form specifies inclusive UTC calendar dates.
        const start = criteria.fromDate === undefined ? Number.NEGATIVE_INFINITY : Date.parse(criteria.fromDate + 'T00:00:00.000Z');
        const end = criteria.throughDate === undefined ? Number.POSITIVE_INFINITY : Date.parse(criteria.throughDate + 'T23:59:59.999Z');
        const dateFiltered = criteria.fromDate !== undefined || criteria.throughDate !== undefined;

        for (const activity of this.projection.activities(snapshot))
        {
            const { session, timestamp, model, kind, text, inspection } = activity;
            if (!this.matchesFilters(activity, criteria)) continue;
            if (dateFiltered)
            {
                const time = timestamp === null ? NaN : Date.parse(timestamp);
                if (!(time >= start && time <= end)) continue;
            }

            const snippet = needle === null ? null : this.snippet(text, needle);
            if (needle !== null && snippet === null) continue;

            let group = groups.get(session.key);
            if (group === undefined)
            {
                group = {
                    sessionKey: session.key, parentKey: session.parentKey, sessionId: session.sessionId, agentId: session.agentId,
                    project: session.project.split(/[\\/]+/u).filter(Boolean).at(-1) ?? session.project, hits: []
                };
                groups.set(session.key, group);
            }
            group.hits.push({ kind, timestamp, model, snippet, inspection, href: this.href(inspection) });
        }

        return { generation: snapshot.generation, status: this.coverage(snapshot), groups: [...groups.values()] };
    }

    private matchesFilters(activity: SearchableActivity, criteria: SessionSearchCriteria): boolean
    {
        return (criteria.project === undefined || activity.session.project === criteria.project)
            && (criteria.model === undefined || activity.model === criteria.model)
            && (criteria.kind === undefined || activity.kind === criteria.kind);
    }

    private snippet(fields: readonly string[], needle: RegExp): string | null
    {
        for (const field of fields)
        {
            const match = needle.exec(field);
            if (match === null) continue;
            const start = Math.max(0, match.index - SessionSearchService.snippetContext);
            const end = Math.min(field.length, start + SessionSearchService.snippetLength - 2);
            const excerpt = field.slice(start, end).replace(/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/gu, '');
            return (start > 0 ? '…' : '') + excerpt + (end < field.length ? '…' : '');
        }
        return null;
    }

    private href(inspection: SearchInspectionReference | null): string | null
    {
        if (inspection === null) return null;

        const query = new URLSearchParams({ activity: inspection.activityId });
        if (inspection.revision !== null) query.set('revision', inspection.revision);
        return '/inspection/' + inspection.sessionKey + '?' + query + '#' + encodeURIComponent(inspection.activityId);
    }

    private coverage(snapshot: MonitoringSnapshot): SessionDiscoveryStatus
    {
        if (snapshot.status !== SessionDiscoveryStatus.Complete) return snapshot.status;

        const incomplete = snapshot.sessions.some(session =>
            session.freshness.stale || !session.conversation?.parsed || session.conversation.deferredTrailingRecord
        );
        return incomplete ? SessionDiscoveryStatus.Partial : SessionDiscoveryStatus.Complete;
    }
}
