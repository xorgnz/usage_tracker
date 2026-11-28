import { InspectionDelivery } from '../../../lib/server/inspection/InspectionDelivery';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, setHeaders }) =>
{
    setHeaders({ 'cache-control': 'no-store' });
    return { inspection: await InspectionDelivery.view(params.sessionKey) };
};
