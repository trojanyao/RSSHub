import type { Context } from 'hono';

import InvalidParameterError from '@/errors/types/invalid-parameter';
import type { Data, Route } from '@/types';
import { ViewType } from '@/types';
import { getRouteLimit } from '@/utils/route-limit';

import { buildMovieItems, extractMovieIds, fetchHeyzoHtml, SITE_URL } from './utils';

export const route: Route = {
    path: '/actor/:id',
    categories: ['multimedia'],
    view: ViewType.Videos,
    example: '/heyzo/actor/1699',
    parameters: {
        id: 'Actress numeric ID, e.g. `1699` from `www.heyzo.com/listpages/actor_1699_1`',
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
            source: ['www.heyzo.com/listpages/actor_:id_1'],
            target: '/actor/:id',
        },
    ],
    name: 'Actress',
    maintainers: ['trojanyao'],
    handler,
};

async function handler(ctx: Context): Promise<Data> {
    const id = ctx.req.param('id');
    if (!id || !/^\d+$/.test(id)) {
        throw new InvalidParameterError(`Invalid actress ID: ${id ?? ''}. Expected a numeric ID.`);
    }

    const limit = getRouteLimit(ctx, 20);
    const listUrl = `${SITE_URL}/listpages/actor_${id}_1`;
    const html = await fetchHeyzoHtml(listUrl);
    const { pageTitle, movieIds } = extractMovieIds(html, limit);
    const items = await buildMovieItems(movieIds);

    return {
        title: pageTitle || `HEYZO - Actor ${id}`,
        link: listUrl,
        language: 'ja',
        item: items,
    };
}
