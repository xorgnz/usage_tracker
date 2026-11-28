import { json } from '@sveltejs/kit';
import { InspectionDelivery } from '../../../../lib/server/inspection/InspectionDelivery';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params }) =>
{
    return json(await InspectionDelivery.view(params.sessionKey), { headers: { 'cache-control': 'no-store' } });
};
