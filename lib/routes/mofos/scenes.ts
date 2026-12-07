import type { Context } from 'hono';

import type { Data, Route } from '@/types';
import { ViewType } from '@/types';
import { getRouteLimit } from '@/utils/route-limit';

import type { ApiListResponse, MofosRelease } from './utils';
import { apiFetch, formatReleaseItem, SITE_URL } from './utils';

export const route: Route = {
    path: ['/scenes', '/'],
    categories: ['multimedia'],
    view: ViewType.Videos,
    example: '/mofos/scenes',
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
            source: ['www.mofos.com/', 'www.mofos.com/scenes'],
            target: '/scenes',
        },
    ],
    name: 'Latest Scenes',
    maintainers: ['trojanyao'],
    handler,
};

async function handler(ctx: Context): Promise<Data> {
    const limit = getRouteLimit(ctx, 20);
    const data = await apiFetch<ApiListResponse<MofosRelease>>('/v2/releases', {
        type: 'scene',
        orderBy: '-dateReleased',
        limit,
    });

    const items = (data.result ?? []).map((release) => formatReleaseItem(release));

    return {
        title: 'Mofos - Latest Scenes',
        link: `${SITE_URL}/scenes`,
        language: 'en',
        item: items,
    };
}
