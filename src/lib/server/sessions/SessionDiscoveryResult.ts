import type { SessionDiscoveryStatus, SessionWarning } from '../../sessions/SessionDiscoveryViewModel';
import type { SessionFile } from './SessionFile';

/** Server-only discovery snapshot; file objects are converted before crossing a page boundary. */
export interface SessionDiscoveryResult
{
    status: SessionDiscoveryStatus;
    /** True when discovery checked the full source, even if it reported orphaned subagents. */
    coverageComplete?: boolean;
    sessions: SessionFile[];
    orphanSubagents: SessionFile[];
    warnings: SessionWarning[];
}
