import type { Context } from 'hono';

import type { Data, Route } from '@/types';
import { ViewType } from '@/types';
import ofetch from '@/utils/ofetch';

import { buildSceneItems, extractSceneUrls, SITE_URL } from './utils';

const getRouteLimit = (ctx: { req: { query: (key: string) => string | undefined } }, defaultLimit: number) => {
    const requested = Number.parseInt(ctx.req.query('limit') ?? '', 10);
    return requested > 0 ? requested : defaultLimit;
};

export const route: Route = {
    path: ['/scenes', '/'],
    categories: ['multimedia'],
    view: ViewType.Videos,
    example: '/private/scenes',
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
            source: ['www.private.com/', 'www.private.com/scenes'],
            target: '/scenes',
        },
    ],
    name: 'Latest Scenes',
    maintainers: ['trojanyao'],
    handler,
};

async function handler(ctx: Context): Promise<Data> {
    const limit = getRouteLimit(ctx, 20);
    const listUrl = `${SITE_URL}/scenes/`;
    const html = await ofetch<string>(listUrl);
    const { sceneUrls } = extractSceneUrls(html, limit);
    const items = await buildSceneItems(sceneUrls);

    return {
        title: 'Private - Latest Scenes',
        link: listUrl,
        language: 'en',
        item: items,
    };
}
