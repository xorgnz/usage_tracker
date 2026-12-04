import { error, json } from '@sveltejs/kit';
import { SearchActivityKind, type SessionSearchCriteria } from '../../../lib/search/SessionSearchViewModel';
import { ApplicationConfig } from '../../../lib/server/config/ApplicationConfig';
import { MonitoringCoordinator } from '../../../lib/server/monitoring/MonitoringCoordinator';
import { SessionSearchService } from '../../../lib/server/search/SessionSearchService';
import type { RequestHandler } from './$types';

function field(value: unknown, label: string): string | undefined
{
    if (value === undefined) return undefined;
    if (typeof value !== 'string' || value.length > 4096) error(400, `Invalid ${label}.`);
    return value.trim() || undefined;
}

function dateField(value: unknown, label: string): string | undefined
{
    const date = field(value, label);
    if (date === undefined) return undefined;

    const timestamp = Date.parse(date + 'T00:00:00.000Z');
    if (!/^\d{4}-\d{2}-\d{2}$/u.test(date) || !Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0, 10) !== date)
    {
        error(400, `Invalid ${label}.`);
    }
    return date;
}

async function readCriteria(request: Request): Promise<SessionSearchCriteria>
{
    const body: unknown = await request.json().catch(() => null);
    if (typeof body !== 'object' || body === null || Array.isArray(body)) error(400, 'Expected a search submission.');

    const fields = body as Record<string, unknown>;
    const query = field(fields.query, 'search text') ?? '';
    const project = field(fields.project, 'project');
    const model = field(fields.model, 'model');
    const fromDate = dateField(fields.fromDate, 'start date');
    const throughDate = dateField(fields.throughDate, 'end date');
    const requestedKind = field(fields.kind, 'activity type');
    const kind = Object.values(SearchActivityKind).find(value => value === requestedKind);
    if (requestedKind !== undefined && kind === undefined) error(400, 'Invalid activity type.');
    if (fromDate && throughDate && fromDate > throughDate) error(400, 'Start date must be on or before the end date.');
    if (!query && !project && !model && !fromDate && !throughDate && !kind) error(400, 'Enter search text or choose a filter.');

    return { query, project, model, fromDate, throughDate, kind };
}

export const POST: RequestHandler = async ({ request }) =>
{
    const criteria = await readCriteria(request);
    const configuration = await ApplicationConfig.load(process.cwd());
    const coordinator = MonitoringCoordinator.forSource(configuration.claudeDirectory, configuration.sessionHistoryPath);
    const search = new SessionSearchService(coordinator);
    return json(await search.search(criteria), { headers: { 'cache-control': 'no-store' } });
};
