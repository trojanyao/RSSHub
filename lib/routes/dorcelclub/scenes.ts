import type { Context } from 'hono';

import InvalidParameterError from '@/errors/types/invalid-parameter';
import type { Data, Route } from '@/types';
import { ViewType } from '@/types';
import ofetch from '@/utils/ofetch';

import { buildSceneItems, extractSceneUrls, SITE_URL } from './utils';

const getRouteLimit = (ctx: { req: { query: (key: string) => string | undefined } }, defaultLimit: number) => {
    const requested = Number.parseInt(ctx.req.query('limit') ?? '', 10);
    return requested > 0 ? requested : defaultLimit;
};

export const route: Route = {
    path: ['/scenes/:sorting?', '/'],
    categories: ['multimedia'],
    view: ViewType.Videos,
    example: '/dorcelclub/scenes',
    parameters: {
        sorting: 'Sorting parameter for `news-videos-x-marc-dorcel?sorting=...`, defaults to `new`',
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
    radar: [
        {
            source: [
                'www.dorcelclub.com/',
                'www.dorcelclub.com/en',
                'www.dorcelclub.com/fr',
                'www.dorcelclub.com/en/news-videos-x-marc-dorcel',
                'www.dorcelclub.com/fr/nouvelles-videos-x-marc-dorcel',
            ],
            target: '/scenes',
        },
    ],
    name: 'Latest Scenes',
    maintainers: ['trojanyao'],
    handler,
};

async function handler(ctx: Context): Promise<Data> {
    const sorting = ctx.req.param('sorting') ?? 'new';
    if (!/^[\w-]+$/.test(sorting)) {
        throw new InvalidParameterError(`Invalid DorcelClub sorting: ${sorting}`);
    }

    const limit = getRouteLimit(ctx, 20);
    const listUrl = `${SITE_URL}/en/news-videos-x-marc-dorcel?sorting=${sorting}`;
    const html = await ofetch<string>(listUrl);
    const { sceneUrls } = extractSceneUrls(html, limit);
    const items = await buildSceneItems(sceneUrls);

    return {
        title: 'DorcelClub - Latest Scenes',
        link: listUrl,
        language: 'en',
        item: items,
    };
}
