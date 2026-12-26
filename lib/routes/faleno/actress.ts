import type { Context } from 'hono';

import InvalidParameterError from '@/errors/types/invalid-parameter';
import type { Data, Route } from '@/types';
import { ViewType } from '@/types';
import ofetch from '@/utils/ofetch';

import { buildWorkItems, extractWorkUrls, SITE_URL } from './utils';

const getRouteLimit = (ctx: { req: { query: (key: string) => string | undefined } }, defaultLimit: number) => {
    const requested = Number.parseInt(ctx.req.query('limit') ?? '', 10);
    return requested > 0 ? requested : defaultLimit;
};

export const route: Route = {
    path: '/actress/:id',
    categories: ['multimedia'],
    view: ViewType.Videos,
    example: '/faleno/actress/ai_hongo',
    parameters: {
        id: 'Actress slug from `https://faleno.jp/top/actress/:id/`',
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
            source: ['faleno.jp/top/actress/:id'],
            target: '/actress/:id',
        },
    ],
    name: 'Actress Works',
    maintainers: ['trojanyao'],
    handler: async (ctx: Context): Promise<Data> => {
        const id = ctx.req.param('id')?.trim();
        if (!id) {
            throw new InvalidParameterError('Missing actress id');
        }
        const limit = getRouteLimit(ctx, 20);
        const actressUrl = `${SITE_URL}/actress/${encodeURIComponent(id)}/`;
        const html = await ofetch<string>(actressUrl);
        const { pageTitle, workUrls } = extractWorkUrls(html, limit);
        const items = await buildWorkItems(workUrls);

        return {
            title: `${pageTitle} - FALENO`,
            link: actressUrl,
            language: 'ja',
            item: items,
        };
    },
};
