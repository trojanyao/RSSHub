import type { Context } from 'hono';

import InvalidParameterError from '@/errors/types/invalid-parameter';
import type { Data, Route } from '@/types';
import { ViewType } from '@/types';
import { getRouteLimit } from '@/utils/route-limit';

import type { ApiItemResponse, ApiListResponse, MofosActor, MofosRelease } from './utils';
import { apiFetch, formatReleaseItem, SITE_URL, slugify } from './utils';

export const route: Route = {
    path: '/model/:id',
    categories: ['multimedia'],
    view: ViewType.Videos,
    example: '/mofos/model/6787',
    parameters: {
        id: 'Model ID, can be found in the model page URL, e.g. `6787` from `www.mofos.com/model/6787/zazie-skymm`',
    },
    features: {
        requireConfig: false,
        requirePuppeteer: false,
        antiCrawler: false,
        supportBT: false,
        supportPodcast: false,
        supportScihub: false,
        nsfw: true,
    },
    radar: [
        {
            source: ['www.mofos.com/model/:id/:slug', 'www.mofos.com/model/:id'],
            target: '/model/:id',
        },
    ],
    name: 'Model Scenes',
    maintainers: ['trojanyao'],
    handler,
};

async function handler(ctx: Context): Promise<Data> {
    const id = ctx.req.param('id');
    if (!id || !/^\d+$/.test(id)) {
        throw new InvalidParameterError(`Invalid model ID: ${id ?? ''}. Expected a numeric ID.`);
    }

    const limit = getRouteLimit(ctx, 20);
    const [actorData, scenesData] = await Promise.all([
        apiFetch<ApiItemResponse<MofosActor>>(`/v1/actors/${id}`),
        apiFetch<ApiListResponse<MofosRelease>>('/v2/releases', {
            type: 'scene',
            actorId: id,
            orderBy: '-dateReleased',
            limit,
        }),
    ]);

    const actor = actorData.result;
    const actorSlug = actor?.name ? slugify(actor.name) : '';
    const link = actorSlug ? `${SITE_URL}/model/${id}/${actorSlug}` : `${SITE_URL}/model/${id}`;
    const items = (scenesData.result ?? []).map((release) => formatReleaseItem(release));

    return {
        title: `${actor?.name ?? id} - Mofos`,
        description: actor?.bio,
        link,
        language: 'en',
        item: items,
    };
}
