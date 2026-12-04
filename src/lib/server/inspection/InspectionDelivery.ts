import { error } from '@sveltejs/kit';
import type { InspectionSourceReference, InspectionViewModel } from '../../inspection/InspectionViewModel';
import { SessionDiscoveryStatus } from '../../sessions/SessionDiscoveryViewModel';
import { ApplicationConfig } from '../config/ApplicationConfig';
import { monitoringBrowserKey } from '../monitoring/MonitoringBrowserKey';
import { MonitoringCoordinator } from '../monitoring/MonitoringCoordinator';
import type { MonitoringSnapshot } from '../monitoring/MonitoringSnapshot';
import { InspectionProjection } from './InspectionProjection';
import { InspectionSourceResolver } from './InspectionSourceResolver';

/** Shared HTTP selection handling for the inspection page and endpoints. */
export class InspectionDelivery
{
    private static readonly keyPattern = /^[A-Za-z0-9_-]{43}$/u;

    static async view(sessionKey: string): Promise<InspectionViewModel>
    {
        const snapshot = await this.snapshot(sessionKey);
        const selected = this.selected(snapshot, sessionKey);
        const inspection = new InspectionProjection().project(snapshot, sessionKey);
        if (!selected.conversation?.parsed || inspection === null)
        {
            error(503, 'The selected conversation is currently unavailable.');
        }
        return inspection;
    }

    static async source(sessionKey: string, query: URLSearchParams): Promise<string>
    {
        const reference = this.reference(query);
        const snapshot = await this.snapshot(sessionKey);
        const selected = this.selected(snapshot, sessionKey);
        const source = new InspectionSourceResolver().resolve(snapshot, selected, reference);
        if (source.status === 'found')
        {
            return source.json;
        }
        if (source.status === 'unavailable')
        {
            error(409, 'This source revision is unavailable. Refresh the inspection and try again.');
        }
        error(404, 'Source record not found in the selected conversation family.');
    }

    private static async snapshot(sessionKey: string): Promise<MonitoringSnapshot>
    {
        if (!this.keyPattern.test(sessionKey))
        {
            error(400, 'Invalid inspection session key.');
        }
        const configuration = await ApplicationConfig.load(process.cwd());
        return MonitoringCoordinator.forSource(configuration.claudeDirectory, configuration.sessionHistoryPath).refresh();
    }

    private static selected(snapshot: MonitoringSnapshot, sessionKey: string)
    {
        const selected = snapshot.sessions.find(session => monitoringBrowserKey(session.identity.key) === sessionKey);
        if (selected === undefined)
        {
            if (snapshot.status === SessionDiscoveryStatus.Failed)
            {
                error(503, 'The configured conversation source is currently unavailable.');
            }
            error(404, 'Conversation not found.');
        }
        return selected;
    }

    private static reference(query: URLSearchParams): InspectionSourceReference
    {
        const sessionKey = query.get('sessionKey');
        const revision = query.get('revision');
        const lineNumber = this.location(query.get('lineNumber'));
        const block = query.get('blockIndex');
        const blockIndex = this.location(block);
        if (sessionKey === null || !this.keyPattern.test(sessionKey) || revision === null || !this.keyPattern.test(revision)
            || lineNumber === null || lineNumber === 0 || (block !== null && blockIndex === null))
        {
            error(400, 'Invalid inspection source reference.');
        }
        return { sessionKey, revision, lineNumber, blockIndex };
    }

    private static location(value: string | null): number | null
    {
        if (value === null || !/^\d+$/u.test(value))
        {
            return null;
        }
        const number = Number(value);
        return Number.isSafeInteger(number) ? number : null;
    }
}
