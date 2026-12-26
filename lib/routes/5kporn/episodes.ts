import type { Context } from 'hono';

import type { Data, Route } from '@/types';
import { ViewType } from '@/types';
import ofetch from '@/utils/ofetch';

import type { SearchResponse } from './utils';
import { buildEpisodeItems, extractEpisodeUrls, SITE_URL } from './utils';

const getRouteLimit = (ctx: { req: { query: (key: string) => string | undefined } }, defaultLimit: number) => {
    const requested = Number.parseInt(ctx.req.query('limit') ?? '', 10);
    return requested > 0 ? requested : defaultLimit;
};

export const route: Route = {
    path: ['/episodes', '/'],
    categories: ['multimedia'],
    view: ViewType.Videos,
    example: '/5kporn/episodes',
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
    radar: [
        {
            source: ['www.5kporn.com/', 'www.5kporn.com/episodes'],
            target: '/episodes',
        },
    ],
    name: 'Latest Episodes',
    maintainers: ['trojanyao'],
    handler,
};

async function handler(ctx: Context): Promise<Data> {
    const limit = getRouteLimit(ctx, 12);
    const data = await ofetch<SearchResponse>(`${SITE_URL}/episodes/search`, {
        headers: {
            'X-Requested-With': 'XMLHttpRequest',
        },
        query: {
            page: 1,
        },
    });

    const { episodeUrls } = extractEpisodeUrls(data.html ?? '', limit);
    const items = await buildEpisodeItems(episodeUrls);

    return {
        title: '5Kporn - Latest Episodes',
        link: `${SITE_URL}/`,
        language: 'en',
        item: items,
    };
}
