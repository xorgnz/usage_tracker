import type { InspectionSourceLocation } from './InspectionViewModel';

export function inspectionActivityId(source: InspectionSourceLocation): string
{
    return `${source.sessionKey}.${source.lineNumber}.${source.blockIndex ?? 'record'}`;
}
