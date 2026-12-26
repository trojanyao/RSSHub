import type { Context } from 'hono';

import type { Data, Route } from '@/types';
import { ViewType } from '@/types';
import ofetch from '@/utils/ofetch';

import { buildWorkItems, extractWorkUrls, SITE_URL } from './utils';

const getRouteLimit = (ctx: { req: { query: (key: string) => string | undefined } }, defaultLimit: number) => {
    const requested = Number.parseInt(ctx.req.query('limit') ?? '', 10);
    return requested > 0 ? requested : defaultLimit;
};

export const route: Route = {
    path: ['/works', '/'],
    categories: ['multimedia'],
    view: ViewType.Videos,
    example: '/faleno/works',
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
            source: ['faleno.jp/', 'faleno.jp/top', 'faleno.jp/top/work'],
            target: '/works',
        },
    ],
    name: 'Works',
    maintainers: ['trojanyao'],
    handler: async (ctx: Context): Promise<Data> => {
        const limit = getRouteLimit(ctx, 20);
        const listUrl = `${SITE_URL}/work/`;
        const html = await ofetch<string>(listUrl);
        const { workUrls } = extractWorkUrls(html, limit);
        const items = await buildWorkItems(workUrls);

        return {
            title: 'FALENO - 作品一覧',
            link: listUrl,
            language: 'ja',
            item: items,
        };
    },
};
