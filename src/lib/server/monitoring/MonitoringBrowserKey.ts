import { createHash } from 'node:crypto';

export function monitoringBrowserKey(identity: string): string
{
    return createHash('sha256').update(identity).digest('base64url');
}
