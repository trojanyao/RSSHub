import type { Context } from 'hono';

import InvalidParameterError from '@/errors/types/invalid-parameter';
import type { Data, Route } from '@/types';
import { ViewType } from '@/types';

import { AYLO_BRANDS, BRAND_OPTIONS } from './brands';
import type { ApiListResponse, AyloRelease } from './utils';
import { apiFetch, formatReleaseItem, getCollections, getLimit, normalizeKey, resolveBrand, slugify } from './utils';

export const route: Route = {
    path: '/:brand/site/:id',
    categories: ['multimedia'],
    view: ViewType.Videos,
    example: '/aylo/mofos/site/lets-post-it',
    parameters: {
        brand: {
            description: 'Aylo brand identifier',
            options: BRAND_OPTIONS,
        },
        id: 'Sub-site/series slug, short name, or numeric collection ID, e.g. `lets-post-it`, `lpi`, or `113501`',
    },
    features: {
        requireConfig: false,
        requirePuppeteer: false,
        antiCrawler: false,
        supportBT: false,
        supportPodcast: false,
        supportScihub: false,
        supportRadar: true,
        nsfw: true,
    },
    radar: Object.values(AYLO_BRANDS).map((brand) => ({
        title: `${brand.name} Site Scenes`,
        source: [`${brand.host}${brand.sitePath}/:id/:slug`, `${brand.host}${brand.sitePath}/:id`],
        target: `/${brand.id}/site/:id`,
    })),
    name: 'Site Scenes',
    maintainers: ['trojanyao'],
    handler,
};

async function handler(ctx: Context): Promise<Data> {
    const brand = resolveBrand(ctx.req.param('brand'));
    const id = ctx.req.param('id');
    if (!id) {
        throw new InvalidParameterError('Missing site parameter');
    }

    const collections = await getCollections(brand);
    const targetKey = normalizeKey(id);

    const collection = collections.find((item) => String(item.id) === id || (item.shortName && item.shortName.toLowerCase() === id.toLowerCase()) || normalizeKey(item.name) === targetKey);

    if (!collection) {
        throw new InvalidParameterError(`Unknown ${brand.name} site: ${id}`);
    }

    const limit = getLimit(ctx, 20);
    const data = await apiFetch<ApiListResponse<AyloRelease>>(brand, '/v2/releases', {
        type: 'scene',
        collectionId: collection.id,
        orderBy: '-dateReleased',
        limit: Math.min(limit + 5, 50),
    });

    const items = (data.result ?? []).slice(0, limit).map((release) => formatReleaseItem(brand, release));
    const siteSlug = slugify(collection.name);

    return {
        title: `${collection.name} - ${brand.name}`,
        description: collection.description,
        link: `https://${brand.host}${brand.sitePath}/${siteSlug}`,
        language: 'en',
        item: items,
    };
}
