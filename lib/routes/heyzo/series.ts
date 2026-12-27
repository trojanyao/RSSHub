import type { Context } from 'hono';

import InvalidParameterError from '@/errors/types/invalid-parameter';
import type { Data, Route } from '@/types';
import { ViewType } from '@/types';

import { buildMovieItems, extractMovieIds, fetchHeyzoHtml, getLimit, SITE_URL } from './utils';

export const route: Route = {
    path: '/series/:id',
    categories: ['multimedia'],
    view: ViewType.Videos,
    example: '/heyzo/series/191',
    parameters: {
        id: 'Series numeric ID, e.g. `191` from `www.heyzo.com/listpages/series_191_1`',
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
            source: ['www.heyzo.com/listpages/series_:id_1'],
            target: '/series/:id',
        },
        {
            source: ['en.heyzo.com/listpages/series_:id_1'],
            target: '/series/:id',
        },
    ],
    name: 'Series',
    maintainers: ['trojanyao'],
    handler,
};

async function handler(ctx: Context): Promise<Data> {
    const id = ctx.req.param('id');
    if (!id || !/^\d+$/.test(id)) {
        throw new InvalidParameterError(`Invalid series ID: ${id ?? ''}. Expected a numeric ID.`);
    }

    const limit = getLimit(ctx, 20);
    const listUrl = `${SITE_URL}/listpages/series_${id}_1`;
    const html = await fetchHeyzoHtml(listUrl);
    const { pageTitle, movieIds } = extractMovieIds(html, limit);
    const items = await buildMovieItems(movieIds);

    return {
        title: pageTitle || `HEYZO - Series ${id}`,
        link: listUrl,
        language: 'ja',
        item: items,
    };
}
