import type { Context } from 'hono';

import InvalidParameterError from '@/errors/types/invalid-parameter';
import type { Data, Route } from '@/types';
import { ViewType } from '@/types';
import { getRouteLimit } from '@/utils/route-limit';

import type { ApiListResponse, MofosRelease } from './utils';
import { apiFetch, formatReleaseItem, getCollections, normalizeKey, SITE_URL, slugify } from './utils';

export const route: Route = {
    path: '/site/:id',
    categories: ['multimedia'],
    view: ViewType.Videos,
    example: '/mofos/site/lets-post-it',
    parameters: {
        id: 'Site slug, short name, or collection ID, e.g. `lets-post-it`, `lpi`, or `113501`',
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
            source: ['www.mofos.com/sites/:id'],
            target: '/site/:id',
        },
    ],
    name: 'Site Scenes',
    maintainers: ['trojanyao'],
    handler,
};

async function handler(ctx: Context): Promise<Data> {
    const id = ctx.req.param('id');
    if (!id) {
        throw new InvalidParameterError('Missing Mofos site parameter');
    }

    const collections = await getCollections();
    const targetKey = normalizeKey(id);

    const collection = collections.find((item) => String(item.id) === id || (item.shortName && item.shortName.toLowerCase() === id.toLowerCase()) || normalizeKey(item.name) === targetKey);

    if (!collection) {
        throw new InvalidParameterError(`Unknown Mofos site: ${id}`);
    }

    const limit = getRouteLimit(ctx, 20);
    const data = await apiFetch<ApiListResponse<MofosRelease>>('/v2/releases', {
        type: 'scene',
        collectionId: collection.id,
        orderBy: '-dateReleased',
        limit,
    });

    const items = (data.result ?? []).map((release) => formatReleaseItem(release));
    const siteSlug = slugify(collection.name);

    return {
        title: `${collection.name} - Mofos`,
        description: collection.description,
        link: `${SITE_URL}/sites/${siteSlug}`,
        language: 'en',
        item: items,
    };
}
