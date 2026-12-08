import type { Context } from 'hono';

import InvalidParameterError from '@/errors/types/invalid-parameter';
import type { Data, Route } from '@/types';
import { ViewType } from '@/types';
import { getRouteLimit } from '@/utils/route-limit';

import { AYLO_BRANDS, BRAND_OPTIONS } from './brands';
import type { ApiItemResponse, ApiListResponse, AyloActor, AyloRelease } from './utils';
import { apiFetch, formatReleaseItem, resolveBrand, slugify } from './utils';

export const route: Route = {
    path: '/:brand/model/:id',
    categories: ['multimedia'],
    view: ViewType.Videos,
    example: '/aylo/brazzers/model/417731',
    parameters: {
        brand: {
            description: 'Aylo brand identifier',
            options: BRAND_OPTIONS,
        },
        id: 'Model/pornstar numeric ID from the profile URL, e.g. `417731` from `www.brazzers.com/pornstar/417731/danielle-renae`',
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
    radar: Object.values(AYLO_BRANDS).map((brand) => ({
        title: `${brand.name} Model Scenes`,
        source: [`${brand.host}${brand.actorPath}/:id/:slug`, `${brand.host}${brand.actorPath}/:id`],
        target: `/${brand.id}/model/:id`,
    })),
    name: 'Model Scenes',
    maintainers: ['trojanyao'],
    handler,
};

async function handler(ctx: Context): Promise<Data> {
    const brand = resolveBrand(ctx.req.param('brand'));
    const id = ctx.req.param('id');
    if (!id || !/^\d+$/.test(id)) {
        throw new InvalidParameterError(`Invalid model ID: ${id ?? ''}. Expected a numeric ID.`);
    }

    const limit = getRouteLimit(ctx, 20);
    const [actorData, scenesData] = await Promise.all([
        apiFetch<ApiItemResponse<AyloActor>>(brand, `/v1/actors/${id}`),
        apiFetch<ApiListResponse<AyloRelease>>(brand, '/v2/releases', {
            type: 'scene',
            actorId: id,
            orderBy: '-dateReleased',
            limit: Math.min(limit + 5, 50),
        }),
    ]);

    const actor = actorData.result;
    const actorSlug = actor?.name ? slugify(actor.name) : '';
    const link = actorSlug ? `https://${brand.host}${brand.actorPath}/${id}/${actorSlug}` : `https://${brand.host}${brand.actorPath}/${id}`;
    const items = (scenesData.result ?? []).slice(0, limit).map((release) => formatReleaseItem(brand, release));

    return {
        title: `${actor?.name ?? id} - ${brand.name}`,
        description: actor?.bio,
        link,
        language: 'en',
        item: items,
    };
}
