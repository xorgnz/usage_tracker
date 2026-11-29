import { basename } from 'node:path';
import type { MonitoringSessionState } from './MonitoringSnapshot';

/** Resolves project labels consistently for the parent and its linked subagents. */
export class MonitoringProjectLabels
{
    private readonly sessions: ReadonlyMap<string, MonitoringSessionState>;
    private readonly labels = new Map<string, string>();

    constructor(sessions: ReadonlyMap<string, MonitoringSessionState>)
    {
        this.sessions = sessions;
    }

    label(session: MonitoringSessionState): string
    {
        const root = (session.parentKey === null ? undefined : this.sessions.get(session.parentKey)) ?? session;
        const retained = this.labels.get(root.identity.key);
        if (retained !== undefined) return retained;

        let label = basename(root.file.projectDirectory);
        for (const { value } of root.tracked?.records ?? [])
        {
            if (typeof value === 'object' && value !== null && 'cwd' in value && typeof value.cwd === 'string' && value.cwd.trim() !== '')
            {
                label = value.cwd;
                break;
            }
        }
        this.labels.set(root.identity.key, label);
        return label;
    }
}
