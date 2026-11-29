import { hasInspectionActivity } from '../../../lib/server/inspection/InspectionActivityTarget';
import { InspectionDelivery } from '../../../lib/server/inspection/InspectionDelivery';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, setHeaders, url }) =>
{
    setHeaders({ 'cache-control': 'no-store' });
    const inspection = await InspectionDelivery.view(params.sessionKey);
    const activity = url?.searchParams.get('activity') ?? null;
    const revision = url?.searchParams.get('revision') ?? null;
    const searchTargetUnavailable = activity !== null && !hasInspectionActivity(inspection, activity, revision);
    return { inspection, searchTargetUnavailable };
};
