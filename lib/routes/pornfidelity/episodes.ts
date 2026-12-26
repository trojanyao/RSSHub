import type { Context } from 'hono';

import type { Data, Route } from '@/types';
import { ViewType } from '@/types';
import ofetch from '@/utils/ofetch';

import { buildEpisodeItems, extractEpisodeUrls, SITE_URL } from './utils';

const getRouteLimit = (ctx: { req: { query: (key: string) => string | undefined } }, defaultLimit: number) => {
    const requested = Number.parseInt(ctx.req.query('limit') ?? '', 10);
    return requested > 0 ? requested : defaultLimit;
};

export const route: Route = {
    path: ['/episodes', '/'],
    categories: ['multimedia'],
    view: ViewType.Videos,
    example: '/pornfidelity/episodes',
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
            source: ['www.pornfidelity.com/', 'www.pornfidelity.com/episodes'],
            target: '/episodes',
        },
    ],
    name: 'Episodes',
    maintainers: ['trojanyao'],
    handler: async (ctx: Context): Promise<Data> => {
        const limit = getRouteLimit(ctx, 20);
        const listUrl = `${SITE_URL}/episodes`;
        const html = await ofetch<string>(listUrl);
        const { episodeUrls } = extractEpisodeUrls(html, limit);
        const items = await buildEpisodeItems(episodeUrls);

        return {
            title: 'PornFidelity - Latest Episodes',
            link: listUrl,
            language: 'en',
            item: items,
        };
    },
};
