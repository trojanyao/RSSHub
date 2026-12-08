import type { Context } from 'hono';

import type { Data, Route } from '@/types';
import { ViewType } from '@/types';
import { getRouteLimit } from '@/utils/route-limit';

import { AYLO_BRANDS, BRAND_OPTIONS } from './brands';
import type { ApiListResponse, AyloRelease } from './utils';
import { apiFetch, formatReleaseItem, resolveBrand } from './utils';

export const route: Route = {
    path: ['/:brand/scenes', '/:brand'],
    categories: ['multimedia'],
    view: ViewType.Videos,
    example: '/aylo/brazzers/scenes',
    parameters: {
        brand: {
            description: 'Aylo brand identifier',
            options: BRAND_OPTIONS,
        },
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
        title: `${brand.name} Latest Scenes`,
        source: [`${brand.host}/`, `${brand.host}${brand.listPath}`],
        target: `/${brand.id}/scenes`,
    })),
    name: 'Latest Scenes',
    maintainers: ['trojanyao'],
    handler,
};

async function handler(ctx: Context): Promise<Data> {
    const brand = resolveBrand(ctx.req.param('brand'));
    const limit = getRouteLimit(ctx, 20);
    const data = await apiFetch<ApiListResponse<AyloRelease>>(brand, '/v2/releases', {
        type: 'scene',
        orderBy: '-dateReleased',
        limit: Math.min(limit + 5, 50),
    });

    const items = (data.result ?? []).slice(0, limit).map((release) => formatReleaseItem(brand, release));

    return {
        title: `${brand.name} - Latest Scenes`,
        link: `https://${brand.host}${brand.listPath}`,
        language: 'en',
        item: items,
    };
}
