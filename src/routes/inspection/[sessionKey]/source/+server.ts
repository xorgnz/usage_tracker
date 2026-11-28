import { InspectionDelivery } from '../../../../lib/server/inspection/InspectionDelivery';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, url }) =>
{
    const source = await InspectionDelivery.source(params.sessionKey, url.searchParams);
    return new Response(source, {
        headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
    });
};
